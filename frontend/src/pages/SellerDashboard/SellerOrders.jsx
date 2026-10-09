import { useEffect, useState } from 'react';
import { getSellerOrders } from '../../api/seller';

const money = (cents) => new Intl.NumberFormat(undefined, {
  style: 'currency',
  currency: 'INR',
}).format(cents / 100);

function OrderSection({ title, orders }) {
  return (
    <section className="seller-section">
      <div className="seller-section-heading">
        <h2>{title}</h2>
        <span>{orders.length}</span>
      </div>
      {orders.length === 0 ? (
        <div className="seller-empty-state">No {title.toLowerCase()} orders.</div>
      ) : (
        <div className="seller-table-wrap">
          <table className="seller-table">
            <thead><tr><th>Order</th><th>Buyer</th><th>Note</th><th>Amount</th><th>Date</th></tr></thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order._id}>
                  <td>#{String(order._id).slice(-8).toUpperCase()}</td>
                  <td>{order.buyerId?.displayName || order.buyerId?.username || 'Buyer'}</td>
                  <td>{order.noteId?.title || 'Note unavailable'}</td>
                  <td>{money(order.amountCents)}</td>
                  <td>{new Date(order.createdAt).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function SellerOrders() {
  const [orders, setOrders] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    getSellerOrders()
      .then((data) => setOrders(data.orders))
      .catch((requestError) => setError(requestError.message));
  }, []);

  return (
    <div className="seller-page">
      <div className="seller-page-heading">
        <div><p className="seller-eyebrow">Sales activity</p><h1>Total orders</h1><p className="seller-muted">Review pending and completed orders.</p></div>
      </div>
      {error && <p className="seller-alert" role="alert">{error}</p>}
      <div className="seller-stat-grid seller-stat-grid-two">
        <article className="seller-stat-card"><span>Total orders</span><strong>{orders.length}</strong></article>
        <article className="seller-stat-card"><span>Pending</span><strong>{orders.filter((order) => order.status === 'pending').length}</strong></article>
      </div>
      <OrderSection title="Pending orders" orders={orders.filter((order) => order.status === 'pending')} />
      <OrderSection title="Completed orders" orders={orders.filter((order) => order.status === 'completed')} />
      <OrderSection title="Cancelled orders" orders={orders.filter((order) => order.status === 'cancelled')} />
    </div>
  );
}
