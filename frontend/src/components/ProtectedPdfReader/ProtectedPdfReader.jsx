import React, { Component, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import '../../services/pdfjs';
import './ProtectedPdfReader.css';

if (typeof window !== 'undefined' && !pdfjs.GlobalWorkerOptions.workerSrc) {
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
  ).toString();
}

const THUMBNAIL_WIDTH = 138;

function PdfPageSheet({ page, pageWidth, rotation, viewportRef, onRenderError }) {
  const sheetRef = useRef(null);
  const [nearViewport, setNearViewport] = useState(page === 1);

  useEffect(() => {
    const sheet = sheetRef.current;
    const viewport = viewportRef.current;
    if (!sheet || !viewport || typeof IntersectionObserver === 'undefined') {
      setNearViewport(true);
      return undefined;
    }

    const observer = new IntersectionObserver(([entry]) => {
      setNearViewport(entry.isIntersecting);
    }, { root: viewport, rootMargin: '320px 0px' });
    observer.observe(sheet);
    return () => observer.disconnect();
  }, [viewportRef]);

  return (
    <article
      ref={sheetRef}
      className="protected-pdf-page-sheet"
      id={`protected-pdf-page-${page}`}
      data-pdf-page={page}
      style={{ width: pageWidth, minHeight: Math.max(260, pageWidth * 1.414) }}
    >
      {nearViewport ? (
        <Page
          pageNumber={page}
          width={pageWidth}
          rotate={rotation}
          devicePixelRatio={1}
          renderMode="canvas"
          renderTextLayer={false}
          renderAnnotationLayer={false}
          loading={<div className="protected-pdf-page-loading">Rendering page {page}…</div>}
          onRenderError={onRenderError}
          suspense={false}
        />
      ) : <div className="protected-pdf-page-placeholder" aria-hidden="true" />}
    </article>
  );
}

class PdfErrorBoundary extends Component {
  state = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error) {
    return { hasError: true, errorMessage: error?.message || '' };
  }

  componentDidCatch(error, errorInfo) {
    console.error('[ProtectedPdfReader] Caught render error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="protected-pdf-workspace">
          <main className="protected-pdf-viewport">
            <div className="protected-pdf-state protected-pdf-error" role="alert">
              <span className="material-symbols-outlined" aria-hidden="true">error_outline</span>
              <strong>Unable to render this PDF in the reader.</strong>
              {this.props.fallbackUrl && (
                <a
                  className="protected-pdf-open-fallback"
                  href={this.props.fallbackUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open PDF on this device
                </a>
              )}
              {this.state.errorMessage && (
                <span className="protected-pdf-error-detail">{this.state.errorMessage}</span>
              )}
              {this.props.onRetry && (
                <button
                  type="button"
                  onClick={() => {
                    this.setState({ hasError: false });
                    this.props.onRetry();
                  }}
                >
                  Try again
                </button>
              )}
            </div>
          </main>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function ProtectedPdfReader({
  file,
  title,
  onClose,
  loading = false,
  progress = 0,
  error = '',
  onRetry,
  footer,
  badge,
}) {
  const [pageCount, setPageCount] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [zoom, setZoom] = useState(0.8);
  const [rotation, setRotation] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(() => (
    typeof window === 'undefined' ? true : !window.matchMedia('(max-width: 760px)').matches
  ));
  const [availableWidth, setAvailableWidth] = useState(900);
  const [renderError, setRenderError] = useState('');
  const [fallbackUrl, setFallbackUrl] = useState('');
  const viewportRef = useRef(null);
  const pageInputRef = useRef(null);

  const pageWidth = Math.max(240, Math.floor(availableWidth * zoom));
  const visibleError = error || renderError;

  useEffect(() => {
    setPageCount(0);
    setPageNumber(1);
    setRenderError('');
  }, [file]);

  useEffect(() => {
    if (!(file instanceof Blob)) {
      setFallbackUrl('');
      return undefined;
    }

    const objectUrl = URL.createObjectURL(file);
    setFallbackUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;

    const updateWidth = () => {
      const sidePadding = sidebarOpen ? 72 : 48;
      setAvailableWidth(Math.max(280, Math.min(1120, viewport.clientWidth - sidePadding)));
    };
    updateWidth();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateWidth);
      return () => window.removeEventListener('resize', updateWidth);
    }

    const observer = new ResizeObserver(updateWidth);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [sidebarOpen]);

  const goToPage = useCallback((nextPage) => {
    const clampedPage = Math.max(1, Math.min(pageCount || 1, nextPage));
    setPageNumber(clampedPage);
    document.getElementById(`protected-pdf-page-${clampedPage}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  }, [pageCount]);

  const handleViewportScroll = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const marker = viewport.getBoundingClientRect().top + 88;
    const pages = viewport.querySelectorAll('[data-pdf-page]');
    for (const page of pages) {
      const bounds = page.getBoundingClientRect();
      if (bounds.top <= marker && bounds.bottom > marker) {
        const currentPage = Number(page.dataset.pdfPage);
        setPageNumber((previous) => (previous === currentPage ? previous : currentPage));
        break;
      }
    }
  }, []);

  useEffect(() => {
    function handleKeyDown(event) {
      if ((event.ctrlKey || event.metaKey) && ['p', 's'].includes(event.key.toLowerCase())) {
        event.preventDefault();
        event.stopPropagation();
      }
      if (event.key === 'Escape') onClose?.();
    }
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose]);

  function handlePageSubmit(event) {
    event.preventDefault();
    const requestedPage = Number.parseInt(pageInputRef.current?.value || '', 10);
    if (Number.isInteger(requestedPage)) goToPage(requestedPage);
    else if (pageInputRef.current) pageInputRef.current.value = String(pageNumber);
  }

  function handleDocumentError(loadError) {
    console.error('[ProtectedPdfReader] Unable to load PDF:', loadError);
    setRenderError('This PDF could not be opened. Try refreshing the document.');
  }

  function handlePageError(pageError) {
    console.error('[ProtectedPdfReader] Unable to render PDF page:', pageError);
    setRenderError('A PDF page could not be rendered. Try refreshing the document.');
  }

  const pages = Array.from({ length: pageCount }, (_, index) => index + 1);

  return (
    <section
      className="protected-pdf-reader"
      aria-label={`${title} PDF preview`}
      onContextMenu={(event) => event.preventDefault()}
    >
      <header className="protected-pdf-toolbar">
        <div className="protected-pdf-toolbar-start">
          <button
            type="button"
            className="protected-pdf-icon-button"
            onClick={onClose}
            aria-label="Close preview"
            title="Close preview"
          >
            <span className="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <button
            type="button"
            className="protected-pdf-icon-button"
            onClick={() => setSidebarOpen((open) => !open)}
            aria-label="Toggle page thumbnails"
            title="Page thumbnails"
          >
            <span className="material-symbols-outlined" aria-hidden="true">menu</span>
          </button>
          <div className="protected-pdf-title" title={title}>{title}</div>
          {badge && <span className="protected-pdf-badge">{badge}</span>}
        </div>

        <div className="protected-pdf-controls" aria-label="PDF page controls">
          <form className="protected-pdf-page-form" onSubmit={handlePageSubmit}>
            <input
              ref={pageInputRef}
              key={pageNumber}
              aria-label="Current page"
              defaultValue={pageNumber}
              inputMode="numeric"
              onFocus={(event) => event.currentTarget.select()}
            />
            <span>/ {pageCount || '—'}</span>
          </form>
          <span className="protected-pdf-divider" />
          <button
            type="button"
            className="protected-pdf-icon-button"
            onClick={() => setZoom((value) => Math.max(0.4, Number((value - 0.1).toFixed(2))))}
            disabled={zoom <= 0.4}
            aria-label="Zoom out"
            title="Zoom out"
          >
            <span className="material-symbols-outlined" aria-hidden="true">remove</span>
          </button>
          <button
            type="button"
            className="protected-pdf-zoom-label"
            onClick={() => setZoom(0.8)}
            title="Reset zoom"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="protected-pdf-icon-button"
            onClick={() => setZoom((value) => Math.min(2, Number((value + 0.1).toFixed(2))))}
            disabled={zoom >= 2}
            aria-label="Zoom in"
            title="Zoom in"
          >
            <span className="material-symbols-outlined" aria-hidden="true">add</span>
          </button>
          <span className="protected-pdf-divider" />
          <button
            type="button"
            className="protected-pdf-icon-button"
            onClick={() => setZoom(1)}
            aria-label="Fit page to width"
            title="Fit page to width"
          >
            <span className="material-symbols-outlined" aria-hidden="true">fit_screen</span>
          </button>
          <button
            type="button"
            className="protected-pdf-icon-button"
            onClick={() => setRotation((value) => (value + 90) % 360)}
            aria-label="Rotate pages"
            title="Rotate pages"
          >
            <span className="material-symbols-outlined" aria-hidden="true">rotate_right</span>
          </button>
        </div>

        <div className="protected-pdf-toolbar-end" aria-hidden="true" />
      </header>

      <PdfErrorBoundary onRetry={onRetry} fallbackUrl={fallbackUrl}>
        {(!file || loading || visibleError) ? (
          <div className="protected-pdf-workspace">
            <main className="protected-pdf-viewport" ref={viewportRef}>
              {loading && (
                <div className="protected-pdf-state" role="status">
                  <span className="protected-pdf-spinner" />
                  <strong>Loading PDF…</strong>
                  {progress > 0 && <span>{progress}%</span>}
                </div>
              )}
              {visibleError && !loading && (
                <div className="protected-pdf-state protected-pdf-error" role="alert">
                  <span className="material-symbols-outlined" aria-hidden="true">error_outline</span>
                  <strong>{visibleError}</strong>
                  {fallbackUrl && (
                    <a
                      className="protected-pdf-open-fallback"
                      href={fallbackUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open PDF on this device
                    </a>
                  )}
                  {onRetry && (
                    <button type="button" onClick={onRetry}>
                      Try again
                    </button>
                  )}
                </div>
              )}
              {!loading && !visibleError && !file && (
                <div className="protected-pdf-state" role="status">
                  No PDF is available to preview.
                </div>
              )}
            </main>
          </div>
        ) : (
          <Suspense
            fallback={(
              <div className="protected-pdf-workspace">
                <main className="protected-pdf-viewport">
                  <div className="protected-pdf-state" role="status">
                    <span className="protected-pdf-spinner" />
                    <strong>Preparing PDF…</strong>
                  </div>
                </main>
              </div>
            )}
          >
            <Document
              file={file}
              className="protected-pdf-workspace"
              onLoadSuccess={({ numPages: count }) => {
                setPageCount(count);
                setPageNumber(1);
              }}
              onLoadError={handleDocumentError}
              loading={(
                <main className="protected-pdf-viewport">
                  <div className="protected-pdf-state" role="status">
                    <span className="protected-pdf-spinner" />
                    <strong>Preparing PDF…</strong>
                  </div>
                </main>
              )}
              suspense={false}
            >
              {sidebarOpen && pageCount > 0 && (
                <aside className="protected-pdf-sidebar" aria-label="PDF page thumbnails">
                  {pages.map((page) => (
                    <button
                      type="button"
                      key={`thumb-${page}`}
                      className={`protected-pdf-thumbnail${pageNumber === page ? ' is-active' : ''}`}
                      onClick={() => goToPage(page)}
                      aria-label={`Go to page ${page}`}
                      aria-current={pageNumber === page ? 'page' : undefined}
                    >
                      <span className="protected-pdf-thumbnail-sheet">
                        <Page
                          pageNumber={page}
                          width={THUMBNAIL_WIDTH}
                          rotate={rotation}
                          devicePixelRatio={1}
                          renderMode="canvas"
                          renderTextLayer={false}
                          renderAnnotationLayer={false}
                          loading={<span className="protected-pdf-thumbnail-loading" />}
                          onRenderError={handlePageError}
                          suspense={false}
                        />
                      </span>
                      <span className="protected-pdf-thumbnail-number">{page}</span>
                    </button>
                  ))}
                </aside>
              )}

              <main
                className="protected-pdf-viewport"
                ref={viewportRef}
                onScroll={handleViewportScroll}
              >
                <div className="protected-pdf-page-stack">
                  {pages.map((page) => (
                    <PdfPageSheet
                      key={`page-${page}-${rotation}-${pageWidth}`}
                      page={page}
                      pageWidth={pageWidth}
                      rotation={rotation}
                      viewportRef={viewportRef}
                      onRenderError={handlePageError}
                    />
                  ))}
                </div>
              </main>
            </Document>
          </Suspense>
        )}
      </PdfErrorBoundary>

      {footer && <footer className="protected-pdf-footer">{footer}</footer>}
    </section>
  );
}
