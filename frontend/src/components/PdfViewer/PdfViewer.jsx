import { useEffect, useMemo, useRef, useState } from 'react';
import { Document, Page } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import { getOrFetchWatermarkedPdf } from '../../services/securePdfService';
import { deleteOfflinePdf } from '../../services/pdfStorage';
import '../../services/pdfjs';
import './PdfViewer.css';

/**
 * Custom Canvas PDF Viewer
 * 
 * Key Architectural & Security Specifications:
 * 1. Pure HTML5 <canvas> rendering: Strictly uses react-pdf's canvas renderMode.
 *    No <iframe> or <embed> elements are used, eliminating native browser download/print toolbars.
 * 2. IndexedDB-backed: Retrieves cached Blob offline or downloads directly into IndexedDB.
 * 3. Anti-Piracy / Screenshot deterrence:
 *    - Watermarked dynamically by backend on every page.
 *    - Context menu disabled (`onContextMenu` preventDefault).
 *    - Print shortcuts blocked (Ctrl+P / Cmd+P).
 *    - CSS `user-select: none` to block text highlighting and scrapers.
 *    - Print CSS rules completely hiding the viewer canvas during print attempts.
 * 4. Pagination & Zoom controls with keyboard navigation.
 */
export default function PdfViewer({ noteId, noteTitle = 'Course Note', onClose }) {
  const [pdfBlob, setPdfBlob] = useState(null);
  const [numPages, setNumPages] = useState(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [scale, setScale] = useState(1.15);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [isCached, setIsCached] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pageInput, setPageInput] = useState('1');
  const [renderingPage, setRenderingPage] = useState(true);

  const containerRef = useRef(null);

  // Convert raw Blob to a safe Object URL for PDF.js (revoked on unmount or re-render)
  const pdfSource = useMemo(() => {
    if (!pdfBlob) return null;
    return URL.createObjectURL(pdfBlob);
  }, [pdfBlob]);

  useEffect(() => {
    return () => {
      if (pdfSource) {
        URL.revokeObjectURL(pdfSource);
      }
    };
  }, [pdfSource]);

  // Load PDF from IndexedDB or Backend
  async function loadPdf(forceRefresh = false) {
    if (!noteId) return;
    setLoading(true);
    setError('');
    setProgress(10);

    try {
      const result = await getOrFetchWatermarkedPdf(noteId, {
        title: noteTitle,
        forceRefresh,
        onProgress: (pct) => setProgress(pct),
      });

      setPdfBlob(result.blob);
      setIsCached(result.fromCache);
    } catch (err) {
      console.error('[PdfViewer] Failed to load note:', err);
      setError(err.message || 'Unable to open note. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPdf();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId]);

  // Keyboard Navigation & Anti-Print Shortcuts
  useEffect(() => {
    function handleKeyDown(event) {
      // Intercept browser print shortcut (Ctrl+P / Cmd+P)
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') {
        event.preventDefault();
        return;
      }

      // Intercept browser save shortcut (Ctrl+S / Cmd+S)
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        return;
      }

      // Page Navigation
      if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        setPageNumber((prev) => Math.min(numPages || prev, prev + 1));
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        setPageNumber((prev) => Math.max(1, prev - 1));
      } else if (event.key === 'Escape' && isFullscreen) {
        handleToggleFullscreen();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [numPages, isFullscreen]);

  // Sync page input state with current pageNumber
  useEffect(() => {
    setPageInput(String(pageNumber));
  }, [pageNumber]);

  useEffect(() => {
    setRenderingPage(true);
  }, [pageNumber, scale, pdfSource]);

  function handleDocumentLoadSuccess({ numPages: loadedNumPages }) {
    setNumPages(loadedNumPages);
    setPageNumber(1);
    setLoading(false);
  }

  function handleDocumentLoadError(docError) {
    console.error('[PdfViewer] PDF.js Document Load Error:', docError);
    setError('Failed to render PDF document. The file might be corrupted or in an unsupported format.');
    setLoading(false);
  }

  function handlePageRenderError(renderError) {
    console.error('[PdfViewer] PDF.js Page Render Error:', renderError);
    setRenderingPage(false);
    setError('The PDF was downloaded, but this page could not be rendered. Try refreshing the document.');
  }

  function handlePrevPage() {
    setPageNumber((prev) => Math.max(1, prev - 1));
  }

  function handleNextPage() {
    setPageNumber((prev) => Math.min(numPages || prev, prev + 1));
  }

  function handlePageJump(e) {
    e.preventDefault();
    const parsed = parseInt(pageInput, 10);
    if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= (numPages || 1)) {
      setPageNumber(parsed);
    } else {
      setPageInput(String(pageNumber));
    }
  }

  function handleZoomIn() {
    setScale((prev) => Math.min(2.5, Number((prev + 0.15).toFixed(2))));
  }

  function handleZoomOut() {
    setScale((prev) => Math.max(0.65, Number((prev - 0.15).toFixed(2))));
  }

  function handleResetZoom() {
    setScale(1.15);
  }

  async function handleToggleFullscreen() {
    if (!containerRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await containerRef.current.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch (err) {
      console.warn('Fullscreen toggle not supported or denied:', err);
    }
  }

  async function handleClearOfflineCopy() {
    if (window.confirm('Delete this offline copy from browser storage? You can re-download it when online.')) {
      try {
        await deleteOfflinePdf(noteId);
        setIsCached(false);
        alert('Offline copy removed from IndexedDB.');
      } catch (err) {
        alert('Failed to clear offline storage: ' + err.message);
      }
    }
  }

  return (
    <div
      className={`pdf-viewer-overlay ${isFullscreen ? 'is-fullscreen' : ''}`}
      ref={containerRef}
      onContextMenu={(e) => e.preventDefault()} // Security: Prevent right-click "Save Image As"
    >
      {/* Top Floating Security & Controls Header */}
      <header className="pdf-viewer-header">
        <div className="pdf-header-left">
          {onClose && (
            <button
              type="button"
              className="pdf-btn-icon"
              onClick={onClose}
              title="Close Reader"
              aria-label="Close Reader"
            >
              <span className="material-symbols-outlined">arrow_back</span>
            </button>
          )}
          <div className="pdf-title-meta">
            <h1 className="pdf-doc-title">{noteTitle}</h1>
            <div className="pdf-badges-row">
              <span className="pdf-secure-badge">
                <span className="material-symbols-outlined pdf-lock-icon">lock</span>
                Protected Canvas
              </span>
              {isCached && (
                <span className="pdf-offline-badge" title="Stored in browser IndexedDB">
                  <span className="material-symbols-outlined">offline_pin</span>
                  Offline Ready
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Center: Pagination Controls */}
        <div className="pdf-pagination-bar">
          <button
            type="button"
            className="pdf-btn-control"
            onClick={handlePrevPage}
            disabled={pageNumber <= 1 || loading}
            title="Previous Page (Left Arrow)"
          >
            <span className="material-symbols-outlined">navigate_before</span>
          </button>

          <form className="pdf-page-jump-form" onSubmit={handlePageJump}>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              className="pdf-page-input"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={handlePageJump}
              disabled={loading || !numPages}
              aria-label="Current Page Number"
            />
            <span className="pdf-total-pages">/ {numPages || '–'}</span>
          </form>

          <button
            type="button"
            className="pdf-btn-control"
            onClick={handleNextPage}
            disabled={!numPages || pageNumber >= numPages || loading}
            title="Next Page (Right Arrow)"
          >
            <span className="material-symbols-outlined">navigate_next</span>
          </button>
        </div>

        {/* Right: Zoom & View Actions */}
        <div className="pdf-header-right">
          <div className="pdf-zoom-group">
            <button
              type="button"
              className="pdf-btn-icon"
              onClick={handleZoomOut}
              disabled={scale <= 0.65 || loading}
              title="Zoom Out"
            >
              <span className="material-symbols-outlined">zoom_out</span>
            </button>
            <button
              type="button"
              className="pdf-zoom-label"
              onClick={handleResetZoom}
              title="Reset Zoom"
            >
              {Math.round(scale * 100)}%
            </button>
            <button
              type="button"
              className="pdf-btn-icon"
              onClick={handleZoomIn}
              disabled={scale >= 2.5 || loading}
              title="Zoom In"
            >
              <span className="material-symbols-outlined">zoom_in</span>
            </button>
          </div>

          <button
            type="button"
            className="pdf-btn-icon"
            onClick={handleToggleFullscreen}
            title="Toggle Fullscreen"
          >
            <span className="material-symbols-outlined">
              {isFullscreen ? 'fullscreen_exit' : 'fullscreen'}
            </span>
          </button>

          <button
            type="button"
            className="pdf-btn-icon"
            onClick={() => loadPdf(true)}
            title="Refresh / Re-download"
          >
            <span className="material-symbols-outlined">refresh</span>
          </button>

          {isCached && (
            <button
              type="button"
              className="pdf-btn-icon pdf-btn-danger"
              onClick={handleClearOfflineCopy}
              title="Delete Offline Copy"
            >
              <span className="material-symbols-outlined">delete_sweep</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Reading Viewport */}
      <main className="pdf-canvas-viewport">
        {loading && (
          <div className="pdf-loading-card" role="status">
            <div className="pdf-spinner"></div>
            <p className="pdf-loading-msg">Decrypting and loading watermarked canvas…</p>
            {progress > 0 && progress < 100 && (
              <div className="pdf-progress-track">
                <div className="pdf-progress-fill" style={{ width: `${progress}%` }}></div>
              </div>
            )}
            <small className="pdf-loading-sub">
              {isCached ? 'Loading from IndexedDB' : `Downloading: ${progress}%`}
            </small>
          </div>
        )}

        {error && !loading && (
          <div className="pdf-error-card" role="alert">
            <span className="material-symbols-outlined pdf-error-icon">error_outline</span>
            <h3>Unable to Display Note</h3>
            <p className="pdf-error-text">{error}</p>
            <div className="pdf-error-actions">
              <button
                type="button"
                className="pdf-btn-primary"
                onClick={() => loadPdf(true)}
              >
                <span className="material-symbols-outlined">refresh</span> Retry Download
              </button>
              {onClose && (
                <button
                  type="button"
                  className="pdf-btn-secondary"
                  onClick={onClose}
                >
                  Return to Dashboard
                </button>
              )}
            </div>
          </div>
        )}

        {!loading && !error && renderingPage && pdfSource && (
          <div className="pdf-page-render-status" role="status">Rendering PDF page…</div>
        )}

        {pdfSource && !error && (
          <div className="pdf-document-wrapper">
            <Document
              file={pdfSource}
              onLoadSuccess={handleDocumentLoadSuccess}
              onLoadError={handleDocumentLoadError}
              loading=""
            >
              {/* Strictly render using HTML5 Canvas. Text & Annotation layers disabled to thwart scraping. */}
              <Page
                key={`page_${pageNumber}_scale_${scale}`}
                pageNumber={pageNumber}
                scale={scale}
                renderMode="canvas"
                renderTextLayer={false}
                renderAnnotationLayer={false}
                className="pdf-page-canvas-shadow"
                onRenderSuccess={() => setRenderingPage(false)}
                onRenderError={handlePageRenderError}
              />
            </Document>

            {/* Anti-tamper transparent watermark overlay on the viewport */}
            <div className="pdf-screen-deterrent-overlay" aria-hidden="true"></div>
          </div>
        )}
      </main>

      {/* Bottom Sticky Page Footer on Mobile */}
      <footer className="pdf-mobile-footer">
        <button
          type="button"
          className="pdf-mobile-btn"
          onClick={handlePrevPage}
          disabled={pageNumber <= 1 || loading}
        >
          Previous
        </button>
        <span className="pdf-mobile-page-indicator">
          {pageNumber} / {numPages || '–'}
        </span>
        <button
          type="button"
          className="pdf-mobile-btn"
          onClick={handleNextPage}
          disabled={!numPages || pageNumber >= numPages || loading}
        >
          Next
        </button>
      </footer>
    </div>
  );
}
