import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getSellerDashboard, getSellerOrders, getSellerNotes } from '../../api/seller';

const money = (paise = 0) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
}).format(paise / 100);

function dateLabel(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(value));
}

export default function SellerOverview() {
  const [dashboard, setDashboard] = useState(null);
  const [orders, setOrders] = useState([]);
  const [notes, setNotes] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([getSellerDashboard(), getSellerOrders(), getSellerNotes()])
      .then(([dashboardData, orderData, noteData]) => {
        if (!active) return;
        setDashboard(dashboardData.dashboard);
        setOrders(orderData.orders || []);
        setNotes(noteData.notes || []);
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

  const metricValue = (value) => (loading ? '—' : value ?? 0);
  const publishedNotes = notes.filter((note) => note.status === 'published');
  const metrics = [
    { label: 'Published notes', value: metricValue(dashboard?.noteCount), icon: 'description', tone: 'teal' },
    { label: 'Total orders', value: metricValue(dashboard?.totalOrders), icon: 'shopping_bag', tone: 'neutral' },
    { label: 'Completed sales', value: metricValue(dashboard?.completedOrders), icon: 'check_circle', tone: 'success' },
    { label: 'Captured payments', value: loading ? '—' : money(dashboard?.paidPaise), icon: 'payments', tone: 'clay' },
  ];

  return (
    <div className="seller-page nv-creator-dashboard">
      <div className="seller-page-heading nv-dash-header">
        <div>
          <span className="nv-eyebrow">CREATOR STUDIO</span>
          <h1 className="nv-page-title">Dashboard</h1>
          <p className="seller-muted">Your published notes, orders and captured payments.</p>
        </div>
        <Link to="/seller/notes" className="nv-btn-primary">
          <span className="material-symbols-outlined" aria-hidden="true">add</span>
          Upload a note
        </Link>
      </div>

      {error && <p className="seller-alert" role="alert">{error}</p>}

      <section className="nv-metrics-grid" aria-label="Creator account metrics">
        {metrics.map((metric) => (
          <article className="nv-metric-card" key={metric.label}>
            <div className="nv-metric-card-top">
              <span className="nv-metric-label">{metric.label}</span>
              <span className={`nv-icon-box nv-icon-box-${metric.tone}`}>
                <span className="material-symbols-outlined" aria-hidden="true">{metric.icon}</span>
              </span>
            </div>
            <strong className="nv-metric-val">{metric.value}</strong>
          </article>
        ))}
      </section>

      <div className="nv-analytics-split">
        <section className="nv-panel nv-recent-orders-panel">
          <div className="nv-panel-header">
            <div>
              <h2 className="nv-panel-title">Recent orders</h2>
              <p className="nv-panel-subtitle">Latest orders returned by your account.</p>
            </div>
            <Link to="/seller/orders" className="nv-link-primary">All orders</Link>
          </div>

          {loading ? (
            <div className="seller-empty-state nv-empty-box" role="status">Loading orders…</div>
          ) : orders.length === 0 ? (
            <div className="seller-empty-state nv-empty-box">Orders will appear here after a note is purchased.</div>
          ) : (
            <div className="seller-table-wrap">
              <table className="seller-table nv-table">
                <thead>
                  <tr><th>Order</th><th>Buyer</th><th>Note</th><th>Date</th><th>Amount</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {orders.slice(0, 6).map((order) => (
                    <tr key={order._id}>
                      <td className="nv-mono-id">#{String(order._id).slice(-8).toUpperCase()}</td>
                      <td>{order.buyerId?.displayName || order.buyerId?.username || 'Buyer'}</td>
                      <td>{order.noteId?.title || 'Note unavailable'}</td>
                      <td className="seller-muted">{dateLabel(order.createdAt)}</td>
                      <td className="nv-price-cell">{money(order.amountPaise)}</td>
                      <td><span className={`seller-status ${order.status}`}>{order.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="nv-panel nv-top-notes-panel">
          <div className="nv-panel-header">
            <div>
              <h2 className="nv-panel-title">Published notes</h2>
              <p className="nv-panel-subtitle">Listings available in the marketplace.</p>
            </div>
            <Link to="/seller/notes" className="nv-link-primary">Manage</Link>
          </div>
          {loading ? (
            <div className="nv-empty-hint" role="status">Loading notes…</div>
          ) : publishedNotes.length === 0 ? (
            <div className="nv-empty-hint">
              <p>No notes published yet.</p>
              <Link to="/seller/notes" className="nv-btn-sm">Create your first listing</Link>
            </div>
          ) : (
            <div className="nv-top-notes-list">
              {publishedNotes.slice(0, 6).map((note) => (
                <article key={note._id} className="nv-top-note-item">
                  <span className="material-symbols-outlined nv-note-item-icon" aria-hidden="true">description</span>
                  <div className="nv-note-item-info">
                    <h3 className="nv-note-item-title">{note.title}</h3>
                    <span className="nv-note-item-sub">{note.subject}</span>
                  </div>
                  <strong className="nv-note-item-price">{money(note.pricePaise)}</strong>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="seller-payout-note" aria-label="Payout information">
        <span className="material-symbols-outlined" aria-hidden="true">info</span>
        <p>Captured payment totals are shown here. Payout settlement totals are not available in this app; check your payment provider for settlement records.</p>
        <Link to="/seller/payments">Payment records</Link>
      </section>
    </div>
  );
}
