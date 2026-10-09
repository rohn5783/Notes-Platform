import { useEffect, useState } from 'react';
import { getSellerPayments } from '../../api/seller';

const money = (cents = 0) => new Intl.NumberFormat(undefined, {
  style: 'currency',
  currency: 'INR',
}).format(cents / 100);

export default function SellerPayments() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getSellerPayments()
      .then(setData)
      .catch((requestError) => setError(requestError.message));
  }, []);

  return (
    <div className="seller-page">
      <div className="seller-page-heading">
        <div><p className="seller-eyebrow">Earnings</p><h1>Total payments</h1><p className="seller-muted">Payment totals and transaction history.</p></div>
      </div>
      {error && <p className="seller-alert" role="alert">{error}</p>}
      <section className="seller-stat-grid">
        <article className="seller-stat-card"><span>Completed payments</span><strong>{data ? money(data.summary.completedCents) : '—'}</strong></article>
        <article className="seller-stat-card"><span>Pending payments</span><strong>{data ? money(data.summary.pendingCents) : '—'}</strong></article>
        <article className="seller-stat-card"><span>Transactions</span><strong>{data?.summary.transactionCount ?? '—'}</strong></article>
      </section>
      <section className="seller-section">
        <div className="seller-section-heading"><h2>Recent payments</h2><span>{data?.payments.length ?? 0}</span></div>
        {!data?.payments.length ? (
          <div className="seller-empty-state">Payment records will appear here when orders are processed.</div>
        ) : (
          <div className="seller-table-wrap">
            <table className="seller-table">
              <thead><tr><th>Payment</th><th>Amount</th><th>Status</th><th>Date</th></tr></thead>
              <tbody>
                {data.payments.map((payment) => (
                  <tr key={payment._id}>
                    <td>Order #{String(payment.orderId).slice(-8).toUpperCase()}</td>
                    <td>{money(payment.amountCents)}</td>
                    <td><span className={`seller-status ${payment.status}`}>{payment.status}</span></td>
                    <td>{new Date(payment.createdAt).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
