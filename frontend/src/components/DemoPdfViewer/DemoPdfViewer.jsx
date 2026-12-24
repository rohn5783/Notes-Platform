import { useEffect, useState } from 'react';
import { getBuyerDemoPreview } from '../../api/buyer';
import { isPdfBlob } from '../../services/pdfValidation';
import ProtectedPdfReader from '../ProtectedPdfReader/ProtectedPdfReader';
import './DemoPdfViewer.css';

export default function DemoPdfViewer({
  note,
  onClose,
  onBuy,
  standalone = false,
  alreadyOwned = false,
  buying = false,
  notice = '',
  actionError = '',
}) {
  const [reloadToken, setReloadToken] = useState(0);
  const [state, setState] = useState({
    blob: null,
    error: '',
    loading: true,
  });

  useEffect(() => {
    let active = true;

    async function fetchDemo() {
      try {
        const pdf = await getBuyerDemoPreview(note._id);
        if (!(await isPdfBlob(pdf))) {
          throw new Error('The demo preview response is not a valid PDF. Please try again later.');
        }
        if (!active) return;
        setState({ blob: pdf, error: '', loading: false });
      } catch (loadError) {
        console.error('[DemoPdfViewer] Failed to load demo:', loadError);
        if (!active) return;
        setState({
          blob: null,
          error: loadError.message || 'Unable to load the free demo.',
          loading: false,
        });
      }
    }

    void fetchDemo();
    return () => {
      active = false;
    };
  }, [note._id, reloadToken]);

  function handleRetry() {
    setState({ blob: null, error: '', loading: true });
    setReloadToken((count) => count + 1);
  }

  const price = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format((note.pricePaise || 0) / 100);

  return (
    <ProtectedPdfReader
      file={state.blob}
      title={note.title || 'Free demo'}
      onClose={onClose}
      loading={state.loading}
      error={state.error}
      onRetry={handleRetry}
      badge={note.demoPageCount > 0 ? `Free demo · ${note.demoPageCount} pages` : 'Free demo'}
      standalone={standalone}
      footer={(
        <>
          <span className="demo-reader-footer-copy">
            {actionError || notice || (alreadyOwned
              ? 'You already own this note. Open the full version anytime.'
              : 'This preview is free. Buy the note to unlock all pages.')}
          </span>
          <button
            type="button"
            className="nv-btn-buy demo-reader-buy-button"
            onClick={onBuy}
            disabled={buying}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              {alreadyOwned ? 'menu_book' : 'shopping_cart'}
            </span>
            {alreadyOwned
              ? 'Read full note'
              : buying
                ? 'Opening checkout…'
                : note.pricePaise > 0
                  ? `Buy full note · ${price}`
                  : 'Get full note'}
          </button>
        </>
      )}
    />
  );
}
