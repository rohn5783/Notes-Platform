import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getSellerDashboard } from '../../api/seller';

const money = (cents = 0) => new Intl.NumberFormat(undefined, {
  style: 'currency',
  currency: 'INR',
}).format(cents / 100);

export default function SellerOverview() {
  const [dashboard, setDashboard] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    getSellerDashboard()
      .then((data) => { if (active) setDashboard(data.dashboard); })
      .catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, []);

  return (
    <div className="seller-page">
      <div className="seller-page-heading">
        <div>
          <p className="seller-eyebrow">Seller workspace</p>
          <h1>Dashboard</h1>
          <p className="seller-muted">A summary of your notes, orders, and payments.</p>
        </div>
        <Link className="seller-primary-link" to="/seller/notes">Upload a note</Link>
      </div>

      {error && <p className="seller-alert" role="alert">{error}</p>}

      <section className="seller-stat-grid" aria-label="Seller totals">
        <article className="seller-stat-card">
          <span>Published notes</span>
          <strong>{dashboard?.noteCount ?? '—'}</strong>
          <Link to="/seller/notes">View notes</Link>
        </article>
        <article className="seller-stat-card">
          <span>Total orders</span>
          <strong>{dashboard?.totalOrders ?? '—'}</strong>
          <small>{dashboard?.pendingOrders ?? 0} pending · {dashboard?.completedOrders ?? 0} completed</small>
        </article>
        <article className="seller-stat-card">
          <span>Total payments</span>
          <strong>{dashboard ? money(dashboard.paidCents) : '—'}</strong>
          <small>{dashboard ? `${money(dashboard.pendingPaymentCents)} pending` : 'Loading totals'}</small>
        </article>
      </section>

      <section className="seller-panel seller-overview-panel">
        <div>
          <p className="seller-eyebrow">Next step</p>
          <h2>Publish your first set of notes</h2>
          <p className="seller-muted">Add a title and subject, set a price, then upload a PDF.</p>
        </div>
        <Link className="seller-secondary-link" to="/seller/notes">Open notes</Link>
      </section>
    </div>
  );
}
