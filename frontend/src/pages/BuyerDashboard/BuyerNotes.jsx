import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  createNoteCheckout,
  getBuyerNotes,
  getBuyerOrders,
  verifyNoteCheckout,
} from '../../api/buyer';
import { useAuth } from '../../context/useAuth';
import PdfViewer from '../../components/PdfViewer/PdfViewer';
import DemoPdfViewer from '../../components/DemoPdfViewer/DemoPdfViewer';
import BookCover from '../../components/BookCover';

const formatPrice = (paise) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format((paise || 0) / 100);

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
  const [searchParams, setSearchParams] = useSearchParams();
  const [notes, setNotes] = useState([]);
  const [purchasedNoteIds, setPurchasedNoteIds] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [checkoutBusyNoteId, setCheckoutBusyNoteId] = useState('');
  const [promoCodes, setPromoCodes] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All Categories');
  const searchQuery = searchParams.get('search') || '';
  const [sortBy, setSortBy] = useState('newest');
  const [readingNote, setReadingNote] = useState(null);
  const [demoNote, setDemoNote] = useState(null);
  const mountedRef = useRef(true);
  const categories = [...new Set(notes.map((note) => note.subject).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right));
  const libraryOnly = searchParams.get('view') === 'library';

  useEffect(() => {
    let active = true;
    Promise.all([getBuyerNotes(), getBuyerOrders()])
      .then(([catalog, purchases]) => {
        if (!active) return;
        setNotes(catalog.notes || []);
        setPurchasedNoteIds(
          new Set(purchases.purchasedNoteIds ||
            (purchases.orders || [])
              .filter((order) => order.status === 'completed' && order.noteId?._id)
              .map((order) => order.noteId._id),
          ),
        );
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function updateSearchQuery(value) {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set('search', value);
      else next.delete('search');
      return next;
    }, { replace: true });
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  async function waitForPurchase(noteId) {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 2000));
      if (!mountedRef.current) return;
      try {
        const data = await getBuyerOrders();
        const completed = data.orders.some(
          (order) => order.status === 'completed' && order.noteId?._id === noteId,
        );
        if (completed) {
          setPurchasedNoteIds((current) => new Set(current).add(noteId));
          setError('');
          setNotice('Payment verified! Your PDF is unlocked and ready for download.');
          return;
        }
      } catch {
        // Keep checking briefly
      }
    }
    if (mountedRef.current) {
      setNotice('Payment confirmation is processing. Refresh in a moment to download.');
    }
  }

  async function buyNote(note) {
    setCheckoutBusyNoteId(note._id);
    setError('');
    setNotice('');
    try {
      const idempotencyKey = window.crypto.randomUUID();
      const data = await createNoteCheckout(
        note._id,
        idempotencyKey,
        promoCodes[note._id]?.trim() || '',
      );
      if (data.purchased) {
        setPurchasedNoteIds((current) => new Set(current).add(note._id));
        setNotice('Note unlocked! Your PDF is ready for immediate download.');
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
          setCheckoutBusyNoteId(note._id);
          try {
            const verification = await verifyNoteCheckout({
              razorpayOrderId: paymentResponse.razorpay_order_id,
              razorpayPaymentId: paymentResponse.razorpay_payment_id,
              razorpaySignature: paymentResponse.razorpay_signature,
            });
            if (verification.status === 'completed') {
              setPurchasedNoteIds((current) => new Set(current).add(note._id));
              setNotice('Payment verified! Your PDF is unlocked.');
            } else if (verification.status === 'failed') {
              setError('Payment could not be completed. You may retry checkout.');
            } else {
              setNotice('Payment received and is being confirmed.');
              await waitForPurchase(note._id);
            }
          } catch (verificationError) {
            setError(verificationError.message);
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

  // Filter and Sort
  const filteredAndSortedNotes = notes
    .filter((note) => {
      const matchesCategory = libraryOnly
        || selectedCategory === 'All Categories'
        || note.subject === selectedCategory;
      const matchesLibrary = !libraryOnly || purchasedNoteIds.has(note._id);
      const matchesSearch =
        !searchQuery ||
        note.title?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        note.subject?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        note.description?.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesCategory && matchesSearch && matchesLibrary;
    })
    .sort((a, b) => {
      if (sortBy === 'price-low') return a.pricePaise - b.pricePaise;
      if (sortBy === 'price-high') return b.pricePaise - a.pricePaise;
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      return new Date(b.createdAt) - new Date(a.createdAt); // newest
    });

  return (
    <div className="seller-page nv-browse-page">
      {/* Header Banner */}
      <div className="seller-page-heading nv-dash-header">
        <div>
          <span className="nv-eyebrow">ACADEMIC REPOSITORY</span>
          <h1 className="nv-page-title">{libraryOnly ? 'Your learning library' : 'Explore the marketplace'}</h1>
          <p className="seller-muted">
            {libraryOnly
              ? 'Your purchased notes, ready to continue learning.'
              : 'Thoughtful study material from learners who build.'}
          </p>
        </div>
      </div>

      {/* Razorpay Trust Banner */}
      <div className="nv-security-banner">
        <div className="nv-security-icon">
            <span className="material-symbols-outlined">lock</span>
        </div>
        <div className="nv-security-text">
            <strong>Secure checkout</strong>
          <span>
            Completed purchases are linked to your account and available from your notes library.
          </span>
        </div>
      </div>

      {/* Category Pills Slider */}
      {!libraryOnly && <div className="nv-category-chips-bar">
        {['All Categories', ...categories].map((cat) => (
          <button
            key={cat}
            type="button"
            className={`nv-chip ${selectedCategory === cat ? 'active' : ''}`}
            onClick={() => setSelectedCategory(cat)}
          >
            {cat}
          </button>
        ))}
      </div>}

      {/* Filter, Search & Sort Bar */}
      <div className="nv-toolbar">
        <div className="nv-toolbar-search">
          <span className="material-symbols-outlined">search</span>
          <input
            type="text"
            placeholder={libraryOnly ? 'Search your library…' : 'Search by topic, subject, keywords…'}
            value={searchQuery}
            onChange={(e) => updateSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="nv-search-clear"
              onClick={() => updateSearchQuery('')}
            >
              <span className="material-symbols-outlined">close</span>
            </button>
          )}
        </div>

        <div className="nv-toolbar-actions">
          <div className="nv-select-wrap">
            <span className="material-symbols-outlined nv-select-icon">sort</span>
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
              <option value="newest">Newest First</option>
              <option value="price-low">Price: Low to High</option>
              <option value="price-high">Price: High to Low</option>
              <option value="title">Title: A to Z</option>
            </select>
          </div>

          <div className="nv-count-badge">
            <span>{filteredAndSortedNotes.length} Results</span>
          </div>
        </div>
      </div>

      {error && <p className="seller-alert" role="alert">{error}</p>}
      {notice && <p className="seller-success" role="status">{notice}</p>}

      {/* Notes Grid */}
      {loading ? (
        <div className="buyer-note-grid nv-cards-grid" role="status" aria-label="Loading course notes">
          {[0, 1, 2, 3, 4, 5].map((item) => (
            <div className="nv-skeleton-card" key={item} aria-hidden="true">
              <div className="np-skeleton nv-skeleton-cover" />
              <div className="np-skeleton nv-skeleton-line" style={{ width: '40%' }} />
              <div className="np-skeleton nv-skeleton-line" style={{ width: '85%' }} />
              <div className="np-skeleton nv-skeleton-line" style={{ width: '60%' }} />
            </div>
          ))}
        </div>
      ) : filteredAndSortedNotes.length === 0 ? (
        <div className="seller-empty-state nv-empty-box">
          <span className="material-symbols-outlined" style={{ fontSize: 44, opacity: 0.5 }}>
            library_books
          </span>
          <p>
            {notes.length === 0
              ? libraryOnly ? 'Your purchased notes will appear here.' : 'No notes published in the library yet.'
              : libraryOnly
                ? 'No purchased notes match this search.'
                : 'No notes match your category or search criteria.'}
          </p>
          {(selectedCategory !== 'All Categories' || searchQuery) && (
            <button
              type="button"
              className="nv-btn-sm"
              onClick={() => {
                setSelectedCategory('All Categories');
                updateSearchQuery('');
              }}
            >
              Clear All Filters
            </button>
          )}
        </div>
      ) : (
        <div className="buyer-note-grid nv-cards-grid">
          {filteredAndSortedNotes.map((note) => {
            const alreadyPurchased = purchasedNoteIds.has(note._id);
            const isBusy = checkoutBusyNoteId === note._id;

            return (
              <article className="nv-note-card group" key={note._id}>
                <BookCover
                  src={note.coverImageUrl}
                  title={note.title}
                  subject={note.subject}
                  fileSize={note.fileSize}
                  className="nv-note-card-cover"
                />

                <div className="nv-note-card-header">
                  <span className="nv-badge-cat">{note.subject}</span>
                  {alreadyPurchased && <span className="nv-badge-owned">Owned</span>}
                </div>

                <h2 className="nv-note-card-title">{note.title}</h2>
                <p className="nv-note-card-desc">
                  {note.description || 'No description provided.'}
                </p>

                <div className="nv-note-card-meta">
                  <div className="nv-meta-row">
                    <span className="material-symbols-outlined">school</span>
                    <span className="nv-meta-seller">
                      {note.sellerId?.displayName ||
                        note.sellerId?.username ||
                        'Seller'}
                    </span>
                  </div>
                </div>

                {note.discountPercent ? (
                  <div className="nv-promo-entry">
                    <label htmlFor={`promo-${note._id}`}>Promo code · {note.discountPercent}% off</label>
                    <input
                      id={`promo-${note._id}`}
                      value={promoCodes[note._id] || ''}
                      maxLength={32}
                      autoCapitalize="characters"
                      placeholder="Enter code"
                      onChange={(event) => setPromoCodes((current) => ({
                        ...current,
                        [note._id]: event.target.value.toUpperCase(),
                      }))}
                    />
                  </div>
                ) : null}

                <div className="nv-note-card-footer">
                  <div className="nv-note-price-wrap">
                    <span className="nv-note-price-label">Price</span>
                    <strong className="nv-note-price-val">
                      {note.pricePaise === 0 ? 'Free' : formatPrice(note.pricePaise)}
                    </strong>
                  </div>

                  {alreadyPurchased ? (
                    <button
                      className="nv-btn-download"
                      type="button"
                      onClick={() => setReadingNote(note)}
                      title="Read securely in canvas viewer"
                    >
                      <span className="material-symbols-outlined">menu_book</span>
                      Read Securely
                    </button>
                  ) : (
                    <button
                      className="nv-btn-buy"
                      type="button"
                      onClick={() => buyNote(note)}
                      disabled={Boolean(checkoutBusyNoteId)}
                    >
                      {isBusy ? (
                        <>
                          <span className="material-symbols-outlined nv-spin">
                            progress_activity
                          </span>
                          Opening…
                        </>
                      ) : (
                        <>
                          <span className="material-symbols-outlined">
                            shopping_cart
                          </span>
                          {note.pricePaise === 0 ? 'Get Note' : 'Buy Note'}
                        </>
                      )}
                    </button>
                  )}
                </div>
                {note.demoPageCount > 0 && (
                  <button
                    type="button"
                    className="nv-demo-preview-button"
                    onClick={() => setDemoNote(note)}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">visibility</span>
                    Preview {note.demoPageCount} pages · Free
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}

      {readingNote && (
        <PdfViewer
          noteId={readingNote._id}
          noteTitle={readingNote.title}
          onClose={() => setReadingNote(null)}
        />
      )}
      {demoNote && (
        <DemoPdfViewer
          note={demoNote}
          onClose={() => setDemoNote(null)}
          onBuy={() => {
            const noteToBuy = demoNote;
            setDemoNote(null);
            void buyNote(noteToBuy);
          }}
        />
      )}
    </div>
  );
}
