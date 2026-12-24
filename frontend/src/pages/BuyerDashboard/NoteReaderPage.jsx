import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  createNoteCheckout,
  getBuyerNotes,
  getBuyerOrders,
  verifyNoteCheckout,
} from '../../api/buyer';
import { useAuth } from '../../context/useAuth';
import PdfViewer from '../../components/PdfViewer/PdfViewer';
import DemoPdfViewer from '../../components/DemoPdfViewer/DemoPdfViewer';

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

export default function NoteReaderPage({ mode = 'full' }) {
  const { noteId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const isDemo = mode === 'demo';

  const initialNote = location.state?.note && location.state.note._id === noteId
    ? location.state.note
    : null;
  const fallbackReturnPath = location.state?.from || (isDemo ? '/buyer/notes' : '/buyer/notes?view=library');

  const [note, setNote] = useState(initialNote);
  const [alreadyOwned, setAlreadyOwned] = useState(Boolean(location.state?.owned));
  const [buying, setBuying] = useState(false);
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');

  // Load metadata when the reader URL is refreshed or opened directly in a new tab.
  useEffect(() => {
    if (!noteId || initialNote) return undefined;
    let active = true;
    Promise.all([getBuyerNotes(), getBuyerOrders()])
      .then(([catalog, purchases]) => {
        if (!active) return;
        const found = (catalog.notes || []).find((item) => item._id === noteId);
        if (found) setNote(found);
        const ownedIds = new Set(
          purchases.purchasedNoteIds ||
            (purchases.orders || [])
              .filter((order) => order.status === 'completed' && order.noteId?._id)
              .map((order) => order.noteId._id),
        );
        if (ownedIds.has(noteId)) setAlreadyOwned(true);
      })
      .catch(() => {
        // Keep the reader functional even if metadata lookup fails (e.g. offline cache).
      });
    return () => {
      active = false;
    };
  }, [initialNote, noteId]);

  useEffect(() => {
    const previousTitle = document.title;
    const titleLabel = note?.title || (isDemo ? 'Free demo preview' : 'Study note');
    document.title = `${titleLabel} — Notes Platform`;
    return () => {
      document.title = previousTitle;
    };
  }, [isDemo, note?.title]);

  const handleClose = useCallback(() => {
    if (window.history.state?.idx > 0) {
      navigate(-1);
    } else {
      navigate(fallbackReturnPath, { replace: true });
    }
  }, [fallbackReturnPath, navigate]);

  const openFullReader = useCallback(() => {
    navigate(`/buyer/notes/${encodeURIComponent(noteId)}/read`, {
      replace: true,
      state: { note, from: fallbackReturnPath, owned: true },
    });
  }, [fallbackReturnPath, navigate, note, noteId]);

  async function handleBuyFromDemo() {
    if (alreadyOwned) {
      openFullReader();
      return;
    }
    if (!note) {
      navigate('/buyer/notes');
      return;
    }

    setBuying(true);
    setActionError('');
    setActionMessage('');
    try {
      const idempotencyKey = window.crypto.randomUUID();
      const data = await createNoteCheckout(note._id, idempotencyKey, '');
      if (data.purchased) {
        setAlreadyOwned(true);
        openFullReader();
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
        theme: { color: '#1B5E5A' },
        handler: async (paymentResponse) => {
          try {
            const verification = await verifyNoteCheckout({
              razorpayOrderId: paymentResponse.razorpay_order_id,
              razorpayPaymentId: paymentResponse.razorpay_payment_id,
              razorpaySignature: paymentResponse.razorpay_signature,
            });
            if (verification.status === 'completed') {
              setAlreadyOwned(true);
              openFullReader();
            } else if (verification.status === 'failed') {
              setActionError('Payment could not be completed. You can retry checkout.');
            } else {
              setActionMessage('Payment received and is being confirmed. Refresh your library shortly.');
            }
          } catch (verificationError) {
            setActionError(verificationError.message || 'Unable to verify payment right now.');
          } finally {
            setBuying(false);
          }
        },
        modal: { ondismiss: () => setBuying(false) },
      });

      checkout.on('payment.failed', () => {
        setBuying(false);
        setActionError('Payment did not complete. You can retry checkout.');
      });
      checkout.open();
    } catch (requestError) {
      setActionError(requestError.message || 'Unable to start checkout.');
      setBuying(false);
    }
  }

  if (isDemo) {
    return (
      <DemoPdfViewer
        note={note || { _id: noteId, title: 'Free demo', pricePaise: 0, demoPageCount: 0 }}
        standalone
        alreadyOwned={alreadyOwned}
        buying={buying}
        notice={actionMessage}
        actionError={actionError}
        onClose={handleClose}
        onBuy={handleBuyFromDemo}
      />
    );
  }

  return (
    <PdfViewer
      noteId={noteId}
      noteTitle={note?.title || 'Study note'}
      standalone
      onClose={handleClose}
    />
  );
}
