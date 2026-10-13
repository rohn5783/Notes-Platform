import { useEffect, useMemo, useState } from 'react';
import { Document, Page } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import { getBuyerDemoPreview } from '../../api/buyer';
import '../../services/pdfjs';
import { isPdfBlob } from '../../services/pdfValidation';
import './DemoPdfViewer.css';

export default function DemoPdfViewer({ note, onClose, onBuy }) {
  const [blob, setBlob] = useState(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const source = useMemo(() => blob ? URL.createObjectURL(blob) : null, [blob]);

  useEffect(() => () => {
    if (source) URL.revokeObjectURL(source);
  }, [source]);

  useEffect(() => {
    let active = true;
    getBuyerDemoPreview(note._id)
      .then(async (pdf) => {
        if (!active) return;
        if (!(await isPdfBlob(pdf))) throw new Error('The demo preview response is not a valid PDF. Please try again later.');
        if (!active) return;
        setBlob(pdf);
      })
      .catch((requestError) => active && setError(requestError.message || 'Unable to load the free demo.'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [note._id]);

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowRight') setPageNumber((current) => Math.min(pageCount, current + 1));
      if (event.key === 'ArrowLeft') setPageNumber((current) => Math.max(1, current - 1));
      if ((event.ctrlKey || event.metaKey) && ['p', 's'].includes(event.key.toLowerCase())) event.preventDefault();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, pageCount]);

  return (
    <div className="demo-viewer-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="demo-viewer" role="dialog" aria-modal="true" aria-labelledby="demo-viewer-title" onContextMenu={(event) => event.preventDefault()}>
        <header className="demo-viewer-header">
          <div>
            <span className="demo-viewer-kicker">FREE DEMO · ALWAYS FREE</span>
            <h2 id="demo-viewer-title">{note.title}</h2>
            <p>Preview {note.demoPageCount} pages before buying the full note.</p>
          </div>
          <button type="button" className="demo-viewer-close" onClick={onClose} aria-label="Close demo preview">×</button>
        </header>

        <main className="demo-viewer-content">
          {loading && <p className="demo-viewer-status" role="status">Loading your free preview…</p>}
          {error && !loading && <p className="demo-viewer-error" role="alert">{error}</p>}
          {source && !error && (
            <>
              <div className="demo-pdf-page">
                <Document
                  file={source}
                  onLoadSuccess={({ numPages }) => { setPageCount(numPages); setPageNumber(1); }}
                  onLoadError={(loadError) => {
                    console.error('[DemoPdfViewer] Unable to load PDF:', loadError);
                    setError('Unable to open this demo PDF. Please try again later.');
                  }}
                  loading={<p className="demo-viewer-status">Preparing pages…</p>}
                >
                  <Page
                    pageNumber={pageNumber}
                    width={Math.max(240, Math.min(760, window.innerWidth - 48))}
                    renderMode="canvas"
                    renderTextLayer={false}
                    renderAnnotationLayer={false}
                    loading={<p className="demo-viewer-status" role="status">Rendering page…</p>}
                    onRenderError={(renderError) => {
                      console.error('[DemoPdfViewer] Unable to render PDF page:', renderError);
                      setError('Unable to render this demo page. The PDF may be damaged or use an unsupported feature.');
                    }}
                  />
                </Document>
              </div>
              <nav className="demo-viewer-pages" aria-label="Demo page controls">
                <button type="button" onClick={() => setPageNumber((page) => Math.max(1, page - 1))} disabled={pageNumber <= 1}>Previous</button>
                <span>Page {pageNumber} of {pageCount || note.demoPageCount}</span>
                <button type="button" onClick={() => setPageNumber((page) => Math.min(pageCount, page + 1))} disabled={!pageCount || pageNumber >= pageCount}>Next</button>
              </nav>
            </>
          )}
        </main>

        <footer className="demo-viewer-footer">
          <span>This preview is free. The full note unlocks after purchase.</span>
          <button type="button" className="nv-btn-buy" onClick={onBuy}>
            <span className="material-symbols-outlined" aria-hidden="true">shopping_cart</span>
            Buy full note · {new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(note.pricePaise / 100)}
          </button>
        </footer>
      </section>
    </div>
  );
}
