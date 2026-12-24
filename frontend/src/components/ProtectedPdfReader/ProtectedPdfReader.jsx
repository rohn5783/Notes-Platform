import { Component, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import pdfWorkerUrl from '../../services/pdfjsWorker.js?worker&url';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import './ProtectedPdfReader.css';

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const THUMBNAIL_WIDTH = 138;

function getPdfDevicePixelRatio() {
  if (typeof window === 'undefined') return 1;
  return Math.min(2, Math.max(1, window.devicePixelRatio || 1));
}

function PdfPageSheet({ page, pageWidth, rotation, viewportRef, onRenderError }) {
  const sheetRef = useRef(null);
  const [nearViewport, setNearViewport] = useState(page === 1);

  useEffect(() => {
    const sheet = sheetRef.current;
    const viewport = viewportRef.current;
    if (!sheet || !viewport || typeof IntersectionObserver === 'undefined') {
      return undefined;
    }

    const observer = new IntersectionObserver(([entry]) => {
      setNearViewport(entry.isIntersecting);
    }, { root: viewport, rootMargin: '360px 0px' });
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
          devicePixelRatio={getPdfDevicePixelRatio()}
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
              {this.state.errorMessage && (
                <span className="protected-pdf-error-detail">{this.state.errorMessage}</span>
              )}
              {this.props.onRetry && (
                <button
                  type="button"
                  onClick={() => {
                    this.setState({ hasError: false, errorMessage: '' });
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
  standalone = false,
}) {
  const [pageCount, setPageCount] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [zoom, setZoom] = useState(() => (
    typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches ? 1 : 0.85
  ));
  const [rotation, setRotation] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(() => (
    typeof window === 'undefined' ? true : !window.matchMedia('(max-width: 760px)').matches
  ));
  const [availableWidth, setAvailableWidth] = useState(900);
  const [renderError, setRenderError] = useState('');
  const [loadedFile, setLoadedFile] = useState(null);
  const viewportRef = useRef(null);
  const pageInputRef = useRef(null);

  const isSameFile = loadedFile === file;
  const activePageCount = isSameFile ? pageCount : 0;
  const activePageNumber = isSameFile ? pageNumber : 1;
  const activeRenderError = isSameFile ? renderError : '';
  const pageWidth = Math.max(240, Math.floor(availableWidth * zoom));
  const visibleError = error || activeRenderError;
  const readingPercent = activePageCount > 0
    ? Math.min(100, Math.round((activePageNumber / activePageCount) * 100))
    : 0;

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
  }, [sidebarOpen, file, loading]);

  const goToPage = useCallback((nextPage) => {
    const maxPage = activePageCount || 1;
    const clampedPage = Math.max(1, Math.min(maxPage, nextPage));
    setPageNumber(clampedPage);
    document.getElementById(`protected-pdf-page-${clampedPage}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  }, [activePageCount]);

  const handleViewportScroll = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const marker = viewport.getBoundingClientRect().top + 96;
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
        return;
      }
      if (event.key === 'Escape') {
        onClose?.();
        return;
      }
      const targetTag = event.target?.tagName?.toLowerCase();
      if (targetTag === 'input' || targetTag === 'textarea' || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      if (activePageCount > 0) {
        if (event.key === 'ArrowRight' || event.key === 'PageDown') {
          event.preventDefault();
          goToPage(activePageNumber + 1);
        } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
          event.preventDefault();
          goToPage(activePageNumber - 1);
        }
      }
      if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        setZoom((value) => Math.min(2, Number((value + 0.1).toFixed(2))));
      } else if (event.key === '-') {
        event.preventDefault();
        setZoom((value) => Math.max(0.4, Number((value - 0.1).toFixed(2))));
      }
    }
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [activePageCount, activePageNumber, goToPage, onClose]);

  function handlePageSubmit(event) {
    event.preventDefault();
    const requestedPage = Number.parseInt(pageInputRef.current?.value || '', 10);
    if (Number.isInteger(requestedPage)) goToPage(requestedPage);
    else if (pageInputRef.current) pageInputRef.current.value = String(activePageNumber);
  }

  function handleDocumentError(loadError) {
    console.error('[ProtectedPdfReader] Unable to load PDF:', loadError);
    setLoadedFile(file);
    setRenderError(loadError?.message || 'This PDF could not be opened. Try refreshing the document.');
  }

  function handlePageError(pageError) {
    console.error('[ProtectedPdfReader] Unable to render PDF page:', pageError);
    setLoadedFile(file);
    setRenderError(pageError?.message || 'A PDF page could not be rendered. Try refreshing the document.');
  }

  const pages = Array.from({ length: activePageCount }, (_, index) => index + 1);

  return (
    <section
      className={`protected-pdf-reader${standalone ? ' is-standalone' : ''}`}
      aria-label={`${title} PDF reader`}
      onContextMenu={(event) => event.preventDefault()}
    >
      <header className="protected-pdf-toolbar">
        <div className="protected-pdf-toolbar-start">
          <button
            type="button"
            className="protected-pdf-back-button"
            onClick={onClose}
            aria-label="Go back"
            title="Back (Esc)"
          >
            <span className="material-symbols-outlined" aria-hidden="true">arrow_back</span>
            <span className="protected-pdf-back-label">Back</span>
          </button>
          <button
            type="button"
            className="protected-pdf-icon-button"
            onClick={() => setSidebarOpen((open) => !open)}
            aria-label="Toggle page thumbnails"
            aria-pressed={sidebarOpen}
            title="Page thumbnails"
          >
            <span className="material-symbols-outlined" aria-hidden="true">view_sidebar</span>
          </button>
          <div className="protected-pdf-title" title={title}>{title}</div>
          {badge && <span className="protected-pdf-badge">{badge}</span>}
        </div>

        <div className="protected-pdf-controls" aria-label="PDF page controls">
          <button
            type="button"
            className="protected-pdf-icon-button"
            onClick={() => goToPage(activePageNumber - 1)}
            disabled={activePageCount === 0 || activePageNumber <= 1}
            aria-label="Previous page"
            title="Previous page"
          >
            <span className="material-symbols-outlined" aria-hidden="true">chevron_left</span>
          </button>
          <form className="protected-pdf-page-form" onSubmit={handlePageSubmit}>
            <input
              ref={pageInputRef}
              key={`${activePageCount}-${activePageNumber}`}
              aria-label="Current page"
              defaultValue={activePageNumber}
              inputMode="numeric"
              disabled={activePageCount === 0}
              onFocus={(event) => event.currentTarget.select()}
            />
            <span>/ {activePageCount || '—'}</span>
          </form>
          <button
            type="button"
            className="protected-pdf-icon-button"
            onClick={() => goToPage(activePageNumber + 1)}
            disabled={activePageCount === 0 || activePageNumber >= activePageCount}
            aria-label="Next page"
            title="Next page"
          >
            <span className="material-symbols-outlined" aria-hidden="true">chevron_right</span>
          </button>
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
            onClick={() => setZoom(0.85)}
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

        <div className="protected-pdf-toolbar-end" aria-hidden="true">
          {activePageCount > 0 && (
            <span className="protected-pdf-progress-label">{readingPercent}%</span>
          )}
        </div>

        {activePageCount > 0 && (
          <div className="protected-pdf-reading-track" aria-hidden="true">
            <div className="protected-pdf-reading-bar" style={{ width: `${readingPercent}%` }} />
          </div>
        )}
      </header>

      <PdfErrorBoundary onRetry={onRetry}>
        {(!file || loading || visibleError) ? (
          <div className="protected-pdf-workspace">
            <main className="protected-pdf-viewport" ref={viewportRef}>
              {loading && (
                <div className="protected-pdf-state" role="status">
                  <span className="protected-pdf-spinner" />
                  <strong>Opening PDF…</strong>
                  {progress > 0 && <span className="protected-pdf-progress-pct">{progress}%</span>}
                  {progress > 0 && (
                    <div className="protected-pdf-load-track" aria-hidden="true">
                      <div className="protected-pdf-load-fill" style={{ width: `${progress}%` }} />
                    </div>
                  )}
                </div>
              )}
              {visibleError && !loading && (
                <div className="protected-pdf-state protected-pdf-error" role="alert">
                  <span className="material-symbols-outlined" aria-hidden="true">error_outline</span>
                  <strong>{visibleError}</strong>
                  <div className="protected-pdf-error-actions">
                    {onRetry && (
                      <button type="button" onClick={onRetry}>
                        Try again
                      </button>
                    )}
                    <button type="button" className="protected-pdf-secondary-btn" onClick={onClose}>
                      Go back
                    </button>
                  </div>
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
                setLoadedFile(file);
                setRenderError('');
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
              {sidebarOpen && activePageCount > 0 && (
                <aside className="protected-pdf-sidebar" aria-label="PDF page thumbnails">
                  {pages.map((page) => (
                    <button
                      type="button"
                      key={`thumb-${page}`}
                      className={`protected-pdf-thumbnail${activePageNumber === page ? ' is-active' : ''}`}
                      onClick={() => goToPage(page)}
                      aria-label={`Go to page ${page}`}
                      aria-current={activePageNumber === page ? 'page' : undefined}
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
