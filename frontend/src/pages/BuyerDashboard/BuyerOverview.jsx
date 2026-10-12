import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { getBuyerNotes, getBuyerOrders } from '../../api/buyer';
import { apiUrl } from '../../api/base';

const formatPrice = (paise = 0) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
}).format(paise / 100);

export default function BuyerOverview() {
  const [notes, setNotes] = useState([]);
  const [orders, setOrders] = useState([]);
  const [orderSummary, setOrderSummary] = useState({ completedCount: 0, totalPaidPaise: 0, orderCount: 0 });
  const [selectedSubject, setSelectedSubject] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [ordersPage, setOrdersPage] = useState(1);
  const [ordersPagination, setOrdersPagination] = useState(null);
  const [purchasedNoteIds, setPurchasedNoteIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([getBuyerNotes(), getBuyerOrders(ordersPage)])
      .then(([catalog, purchaseData]) => {
        if (!active) return;
        setNotes(catalog.notes || []);
        setOrders(purchaseData.orders || []);
        setOrderSummary(purchaseData.summary || { completedCount: 0, totalPaidPaise: 0, orderCount: 0 });
        setOrdersPagination(purchaseData.pagination || null);
        setPurchasedNoteIds(purchaseData.purchasedNoteIds || []);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [ordersPage]);

  const subjects = useMemo(
    () => [...new Set(notes.map((note) => note.subject).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [notes],
  );
  const purchasedNotes = new Set(purchasedNoteIds);
  const filteredNotes = notes.filter((note) => {
    const query = searchQuery.trim().toLowerCase();
    const matchesSubject = !selectedSubject || note.subject === selectedSubject;
    const matchesQuery = !query || [note.title, note.subject, note.description]
      .some((value) => value?.toLowerCase().includes(query));
    return matchesSubject && matchesQuery;
  });

  return (
    <div className="seller-page nv-discover-page">
      <section className="nv-hero-banner">
        <div className="nv-hero-glow" aria-hidden="true" />
        <div className="nv-hero-content">
          <span className="nv-eyebrow">BUYER DASHBOARD</span>
          <h1 className="nv-hero-headline">Find notes for your next study session</h1>
          <p className="nv-hero-subhead">Browse published notes from creators and access your purchases from one place.</p>
          <Link to="/buyer/notes" className="nv-btn-primary">View all notes</Link>
        </div>
      </section>

      <section className="nv-metrics-grid buyer-overview-metrics" aria-label="Your account activity">
        <article className="nv-metric-card">
          <span className="nv-metric-label">Published notes available</span>
          <strong className="nv-metric-val">{loading ? '—' : notes.length}</strong>
        </article>
        <article className="nv-metric-card">
          <span className="nv-metric-label">Your completed purchases</span>
          <strong className="nv-metric-val">{loading ? '—' : orderSummary.completedCount}</strong>
        </article>
        <article className="nv-metric-card">
          <span className="nv-metric-label">Total paid</span>
          <strong className="nv-metric-val">{loading ? '—' : formatPrice(orderSummary.totalPaidPaise)}</strong>
        </article>
      </section>

      <section className="seller-section buyer-payment-history">
        <div className="seller-section-heading">
          <div>
            <h2>Payment &amp; purchase history</h2>
            <p className="seller-muted">Your order status and downloads are tied to server-verified purchases.</p>
          </div>
          <span>{loading ? '—' : orderSummary.orderCount}</span>
        </div>
        {loading ? (
          <div className="seller-empty-state">Loading your orders…</div>
        ) : orders.length === 0 ? (
          <div className="seller-empty-state">Your purchases will appear here after checkout.</div>
        ) : (
          <div className="seller-table-wrap">
            <table className="seller-table">
              <thead><tr><th>Order</th><th>Note</th><th>Amount</th><th>Status</th><th>Date</th><th>PDF</th></tr></thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order._id}>
                    <td>#{String(order._id).slice(-8).toUpperCase()}</td>
                    <td>{order.noteId?.title || 'Note unavailable'}</td>
                    <td>{formatPrice(order.amountPaise)}</td>
                    <td><span className={`seller-status ${order.status}`}>{order.status}</span></td>
                    <td>{order.createdAt ? new Date(order.createdAt).toLocaleDateString() : '—'}</td>
                    <td>
                      {order.status === 'completed' && order.noteId?._id ? (
                        <a className="nv-action-link" href={apiUrl(`/buyer/notes/${encodeURIComponent(order.noteId._id)}/file`)}>
                          <span className="material-symbols-outlined" aria-hidden="true">download</span>Download PDF
                        </a>
                      ) : <span className="seller-muted">Available after verification</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && ordersPagination?.totalPages > 1 && (
          <div className="seller-pagination" aria-label="Purchase history pages">
            <button type="button" className="seller-secondary-link" onClick={() => { setLoading(true); setOrdersPage((current) => Math.max(1, current - 1)); }} disabled={ordersPage <= 1}>Previous</button>
            <span>Page {ordersPagination.page} of {ordersPagination.totalPages}</span>
            <button type="button" className="seller-secondary-link" onClick={() => { setLoading(true); setOrdersPage((current) => Math.min(ordersPagination.totalPages, current + 1)); }} disabled={ordersPage >= ordersPagination.totalPages}>Next</button>
          </div>
        )}
      </section>

      <section className="nv-catalog-section">
        <div className="nv-section-header">
          <div>
            <span className="nv-eyebrow">MARKETPLACE</span>
            <h2 className="nv-section-title">Published notes</h2>
          </div>
          <div className="nv-catalog-controls">
            <label className="sr-only" htmlFor="buyer-note-search">Search notes</label>
            <input
              id="buyer-note-search"
              type="search"
              placeholder="Search notes"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
            <label className="sr-only" htmlFor="buyer-subject-filter">Filter by subject</label>
            <select id="buyer-subject-filter" value={selectedSubject} onChange={(event) => setSelectedSubject(event.target.value)}>
              <option value="">All subjects</option>
              {subjects.map((subject) => <option key={subject} value={subject}>{subject}</option>)}
            </select>
          </div>
        </div>

        {error && <p className="seller-alert" role="alert">{error}</p>}
        {loading ? (
          <div className="seller-empty-state nv-empty-box" role="status">Loading published notes…</div>
        ) : filteredNotes.length === 0 ? (
          <div className="seller-empty-state nv-empty-box">
            {notes.length ? 'No notes match this search.' : 'There are no published notes yet.'}
          </div>
        ) : (
          <div className="buyer-note-grid nv-cards-grid">
            {filteredNotes.slice(0, 6).map((note) => {
              const purchased = purchasedNotes.has(note._id);
              return (
                <article className="nv-note-card" key={note._id}>
                  <div className="nv-note-card-header">
                    <span className="nv-badge-cat">{note.subject || 'Notes'}</span>
                    <span className="nv-badge-file">PDF</span>
                  </div>
                  <h3 className="nv-note-card-title">{note.title}</h3>
                  <p className="nv-note-card-desc">{note.description || 'No description provided.'}</p>
                  <div className="nv-note-card-meta">
                    <div className="nv-meta-row">
                      <span className="material-symbols-outlined" aria-hidden="true">person</span>
                      <span className="nv-meta-seller">{note.sellerId?.displayName || note.sellerId?.username || 'Seller'}</span>
                    </div>
                  </div>
                  <div className="nv-note-card-footer">
                    <div className="nv-note-price-wrap">
                      <span className="nv-note-price-label">Price</span>
                      <strong className="nv-note-price-val">{note.pricePaise === 0 ? 'Free' : formatPrice(note.pricePaise)}</strong>
                    </div>
                    <Link className={purchased ? 'nv-btn-download' : 'nv-btn-buy'} to="/buyer/notes">
                      <span className="material-symbols-outlined" aria-hidden="true">{purchased ? 'download' : 'shopping_bag'}</span>
                      {purchased ? 'My notes' : 'View note'}
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        {!loading && filteredNotes.length > 6 && (
          <div className="nv-catalog-more"><Link to="/buyer/notes" className="nv-link-primary">Browse all {filteredNotes.length} notes</Link></div>
        )}
      </section>
    </div>
  );
}
