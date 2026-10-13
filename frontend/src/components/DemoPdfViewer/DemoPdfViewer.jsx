import { useCallback, useEffect, useState } from 'react';
import { getBuyerDemoPreview } from '../../api/buyer';
import { isPdfBlob } from '../../services/pdfValidation';
import ProtectedPdfReader from '../ProtectedPdfReader/ProtectedPdfReader';
import './DemoPdfViewer.css';

export default function DemoPdfViewer({ note, onClose, onBuy }) {
  const [blob, setBlob] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadDemo = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const pdf = await getBuyerDemoPreview(note._id);
      if (!(await isPdfBlob(pdf))) {
        throw new Error('The demo preview response is not a valid PDF. Please try again later.');
      }
      setBlob(pdf);
    } catch (loadError) {
      console.error('[DemoPdfViewer] Failed to load demo:', loadError);
      setError(loadError.message || 'Unable to load the free demo.');
    } finally {
      setLoading(false);
    }
  }, [note._id]);

  useEffect(() => {
    void loadDemo();
  }, [loadDemo]);

  const price = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format((note.pricePaise || 0) / 100);

  return (
    <ProtectedPdfReader
      file={blob}
      title={note.title || 'Free demo'}
      onClose={onClose}
      loading={loading}
      error={error}
      onRetry={loadDemo}
      badge={`Free demo · ${note.demoPageCount || 0} pages`}
      footer={(
        <>
          <span className="demo-reader-footer-copy">This preview is free. Buy the note to unlock all pages.</span>
          <button type="button" className="nv-btn-buy demo-reader-buy-button" onClick={onBuy}>
            <span className="material-symbols-outlined" aria-hidden="true">shopping_cart</span>
            Buy full note · {price}
          </button>
        </>
      )}
    />
  );
}
