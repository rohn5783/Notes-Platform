import { useEffect, useState } from 'react';
import { getSellerPayments } from '../../api/seller';

const money = (paise = 0) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
}).format(paise / 100);

export default function SellerPayments() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    let active = true;
    getSellerPayments(page)
      .then((result) => { if (active) setData(result); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page]);

  return (
    <div className="seller-page">
      <div className="seller-page-heading">
        <div><p className="nv-eyebrow">Earnings</p><h1 className="nv-page-title">Payments &amp; payouts</h1><p className="seller-muted">Captured and pending payment records for your orders.</p></div>
      </div>
      {error && <p className="seller-alert" role="alert">{error}</p>}
      <section className="seller-stat-grid">
        <article className="nv-metric-card">
          <div className="nv-metric-card-top">
            <span className="nv-metric-label">Captured payments</span>
            <span className="nv-icon-box nv-icon-box-teal"><span className="material-symbols-outlined" aria-hidden="true">payments</span></span>
          </div>
          <strong className="nv-metric-val">{loading ? '—' : money(data?.summary?.completedPaise || 0)}</strong>
        </article>
        <article className="nv-metric-card">
          <div className="nv-metric-card-top">
            <span className="nv-metric-label">Pending payments</span>
            <span className="nv-icon-box nv-icon-box-clay"><span className="material-symbols-outlined" aria-hidden="true">schedule</span></span>
          </div>
          <strong className="nv-metric-val">{loading ? '—' : money(data?.summary?.pendingPaise || 0)}</strong>
        </article>
        <article className="nv-metric-card">
          <div className="nv-metric-card-top">
            <span className="nv-metric-label">Transactions</span>
            <span className="nv-icon-box nv-icon-box-neutral"><span className="material-symbols-outlined" aria-hidden="true">receipt_long</span></span>
          </div>
          <strong className="nv-metric-val">{loading ? '—' : data?.summary?.transactionCount ?? 0}</strong>
        </article>
      </section>
      <div className="seller-payout-note">
        <span className="material-symbols-outlined" aria-hidden="true">info</span>
        <p>These totals reflect payment records in Notes Platform. Payout settlements are handled outside this dashboard and are not included here.</p>
      </div>
      <section className="seller-section">
        <div className="seller-section-heading"><h2>Payment history</h2><span>{loading ? '—' : data?.pagination?.totalCount ?? 0}</span></div>
        {loading ? <div className="seller-empty-state">Loading payment records…</div> : !data?.payments?.length ? (
          <div className="seller-empty-state">Payment records will appear here when orders are processed.</div>
        ) : (
          <div className="seller-table-wrap">
            <table className="seller-table">
              <thead><tr><th>Order &amp; note</th><th>Buyer</th><th>Amount</th><th>Method</th><th>Status</th><th>Date</th></tr></thead>
              <tbody>
                {data.payments.map((payment) => {
                  const order = payment.orderId && typeof payment.orderId === 'object' ? payment.orderId : null;
                  const buyer = payment.buyerId || order?.buyerId;
                  return (
                    <tr key={payment._id}>
                      <td>
                        <strong>#{String(order?._id || payment.orderId || payment._id).slice(-8).toUpperCase()}</strong>
                        <small className="seller-muted">{order?.noteId?.title || 'Note unavailable'}</small>
                      </td>
                      <td>
                        <strong>{buyer?.displayName || buyer?.username || 'Buyer account'}</strong>
                        {buyer?.email && <small className="seller-muted">{buyer.email}</small>}
                      </td>
                      <td>{money(payment.amountPaise)}</td>
                      <td>{payment.paymentMethod || '—'}</td>
                      <td><span className={`seller-status ${payment.status}`}>{payment.status}</span></td>
                      <td>{new Date(payment.createdAt).toLocaleDateString()}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {!loading && data?.pagination?.totalPages > 1 && (
          <div className="seller-pagination" aria-label="Payment history pages">
            <button type="button" className="seller-secondary-link" onClick={() => { setLoading(true); setError(''); setPage((current) => Math.max(1, current - 1)); }} disabled={page <= 1}>
              Previous
            </button>
            <span>Page {data.pagination.page} of {data.pagination.totalPages}</span>
            <button type="button" className="seller-secondary-link" onClick={() => { setLoading(true); setError(''); setPage((current) => Math.min(data.pagination.totalPages, current + 1)); }} disabled={page >= data.pagination.totalPages}>
              Next
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
