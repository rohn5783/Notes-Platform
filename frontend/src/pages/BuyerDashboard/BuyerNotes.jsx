import { useEffect, useRef, useState } from 'react';
import {
  createNoteCheckout,
  getBuyerNotes,
  getBuyerOrders,
  verifyNoteCheckout,
} from '../../api/buyer';
import { useAuth } from '../../context/useAuth';

const formatPrice = (cents) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
}).format((cents || 0) / 100);

const formatSize = (bytes) => bytes >= 1024 * 1024
  ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  : `${Math.max(1, Math.round(bytes / 1024))} KB`;

function loadRazorpayCheckout() {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existingScript = document.querySelector('script[data-razorpay-checkout]');
    if (existingScript) {
      existingScript.addEventListener('load', resolve, { once: true });
      existingScript.addEventListener('error', reject, { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.dataset.razorpayCheckout = 'true';
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(new Error('Unable to load Razorpay Checkout. Check your connection and retry.'));
    };
    document.body.appendChild(script);
  });
}

export default function BuyerNotes() {
  const { user } = useAuth();
  const [notes, setNotes] = useState([]);
  const [purchasedNoteIds, setPurchasedNoteIds] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [checkoutBusyNoteId, setCheckoutBusyNoteId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const mountedRef = useRef(true);

  useEffect(() => {
    let active = true;
    Promise.all([getBuyerNotes(), getBuyerOrders()])
      .then(([catalog, purchases]) => {
        if (!active) return;
        setNotes(catalog.notes);
        setPurchasedNoteIds(new Set(
          purchases.orders
            .filter((order) => order.status === 'completed' && order.noteId?._id)
            .map((order) => order.noteId._id),
        ));
      })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  async function waitForPurchase(noteId) {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 2000));
      if (!mountedRef.current) return;
      try {
        const data = await getBuyerOrders();
        const completed = data.orders.some((order) =>
          order.status === 'completed' && order.noteId?._id === noteId,
        );
        if (completed) {
          setPurchasedNoteIds((current) => new Set(current).add(noteId));
          setError('');
          setNotice('Payment verified. Your PDF is ready to download.');
          return;
        }
      } catch {
        // The webhook may still complete the purchase; keep checking briefly.
      }
    }
    if (mountedRef.current) {
      setNotice('Payment confirmation is taking longer than usual. Refresh this page to check your purchase.');
    }
  }

  async function buyNote(note) {
    setCheckoutBusyNoteId(note._id);
    setError('');
    setNotice('');
    try {
      const idempotencyKey = window.crypto.randomUUID();
      const data = await createNoteCheckout(note._id, idempotencyKey);
      if (data.purchased) {
        setPurchasedNoteIds((current) => new Set(current).add(note._id));
        setNotice('Note purchased. Your PDF is ready to download.');
        return;
      }

      await loadRazorpayCheckout();
      const checkout = new window.Razorpay({
        key: data.checkout.keyId,
        amount: data.checkout.amount,
        currency: data.checkout.currency,
        name: 'Notes Platform',
        description: data.checkout.noteTitle,
        order_id: data.checkout.razorpayOrderId,
        prefill: {
          name: user?.displayName || user?.username || '',
          email: user?.email || '',
        },
        theme: { color: '#4f46e5' },
        handler: async (paymentResponse) => {
          setCheckoutBusyNoteId(note._id);
          try {
            const verification = await verifyNoteCheckout({
              razorpayOrderId: paymentResponse.razorpay_order_id,
              razorpayPaymentId: paymentResponse.razorpay_payment_id,
              razorpaySignature: paymentResponse.razorpay_signature,
            });
            if (verification.status === 'completed') {
              setPurchasedNoteIds((current) => new Set(current).add(note._id));
              setNotice('Payment verified. Your PDF is ready to download.');
            } else if (verification.status === 'failed') {
              setError('Razorpay could not complete the payment. You can retry checkout.');
            } else {
              setNotice('Payment received and is being confirmed. Your order will update shortly.');
              await waitForPurchase(note._id);
            }
          } catch (verificationError) {
            setError(verificationError.message);
            setNotice('If your payment completed, it will appear after Razorpay confirms it.');
            await waitForPurchase(note._id);
          } finally {
            setCheckoutBusyNoteId('');
          }
        },
        modal: { ondismiss: () => setCheckoutBusyNoteId('') },
      });
      checkout.on('payment.failed', () => {
        setCheckoutBusyNoteId('');
        setError('Payment did not complete. You can retry checkout.');
      });
      checkout.open();
    } catch (requestError) {
      setError(requestError.message);
      setCheckoutBusyNoteId('');
    }
  }

  return (
    <div className="seller-page">
      <div className="seller-page-heading">
        <div>
          <p className="seller-eyebrow">Marketplace</p>
          <h1>Buy notes</h1>
          <p className="seller-muted">Browse PDFs uploaded by the Notes Platform seller.</p>
        </div>
      </div>

      <div className="buyer-checkout-notice" role="note">
        <strong>Secure checkout with Razorpay</strong>
        <span>Your payment is confirmed by the server before a PDF download is enabled.</span>
      </div>

      {error && <p className="seller-alert" role="alert">{error}</p>}
      {notice && <p className="seller-success" role="status">{notice}</p>}
      {loading ? (
        <div className="seller-empty-state" role="status">Loading notes…</div>
      ) : notes.length === 0 ? (
        <div className="seller-empty-state">No notes are published yet. Check back after the seller uploads a PDF.</div>
      ) : (
        <div className="buyer-note-grid">
          {notes.map((note) => {
            const alreadyPurchased = purchasedNoteIds.has(note._id);
            return (
              <article className="buyer-note-card" key={note._id}>
                <div className="buyer-note-card-top">
                  <span className="buyer-note-file-icon" aria-hidden="true">PDF</span>
                  <span className="buyer-note-subject">{note.subject}</span>
                </div>
                <h2>{note.title}</h2>
                <p className="buyer-note-description">{note.description || 'Study notes uploaded by the seller.'}</p>
                <dl className="buyer-note-meta">
                  <div><dt>Seller</dt><dd>{note.sellerId?.displayName || note.sellerId?.username || 'Notes Platform seller'}</dd></div>
                  <div><dt>File</dt><dd>{formatSize(note.fileSize || 0)}</dd></div>
                </dl>
                <div className="buyer-note-card-footer">
                  <strong>{formatPrice(note.priceCents)}</strong>
                  {alreadyPurchased ? (
                    <a className="seller-button-primary" href={`/api/buyer/notes/${encodeURIComponent(note._id)}/file`}>
                      Download PDF
                    </a>
                  ) : (
                    <button
                      className="seller-button-primary"
                      type="button"
                      onClick={() => buyNote(note)}
                      disabled={Boolean(checkoutBusyNoteId)}
                    >
                      {checkoutBusyNoteId === note._id ? 'Opening checkout…' : note.priceCents === 0 ? 'Get note' : 'Buy note'}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
