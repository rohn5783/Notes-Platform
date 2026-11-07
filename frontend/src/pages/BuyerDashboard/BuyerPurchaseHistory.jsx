import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getBuyerOrders } from '../../api/buyer';

const EMPTY_SUMMARY = { completedCount: 0, totalPaidPaise: 0, orderCount: 0 };

const formatPrice = (paise = 0) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
}).format(paise / 100);

const formatDate = (date) => (date ? new Date(date).toLocaleDateString('en-IN') : '—');

const statusLabels = {
  pending: 'Pending',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

function OrderStatus({ status }) {
  const label = statusLabels[status] || status || 'Unknown';
  const icon = status === 'completed' ? 'check_circle' : status === 'pending' ? 'schedule' : 'cancel';

  return (
    <span className={`buyer-order-status ${status || 'unknown'}`}>
      <span className="material-symbols-outlined" aria-hidden="true">{icon}</span>
      {label}
    </span>
  );
}

export default function BuyerPurchaseHistory() {
  const [orders, setOrders] = useState([]);
  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('all');
  const [retryCount, setRetryCount] = useState(0);
  const [expandedOrderId, setExpandedOrderId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    getBuyerOrders(page, statusFilter)
      .then((data) => {
        if (!active) return;
        setOrders(data.orders || []);
        setSummary(data.summary || EMPTY_SUMMARY);
        setPagination(data.pagination || null);
      })
      .catch((requestError) => {
        if (!active) return;
        setOrders([]);
        setSummary(EMPTY_SUMMARY);
        setPagination(null);
        setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page, retryCount, statusFilter]);

  function changePage(nextPage) {
    setLoading(true);
    setError('');
    setExpandedOrderId('');
    setPage(nextPage);
  }

  function changeStatusFilter(nextFilter) {
    setLoading(true);
    setError('');
    setExpandedOrderId('');
    setPage(1);
    setStatusFilter(nextFilter);
  }

  function retry() {
    setLoading(true);
    setError('');
    setRetryCount((current) => current + 1);
  }

  return (
    <div className="seller-page buyer-purchases-page">
      <header className="buyer-purchases-hero">
        <div className="buyer-purchases-hero-copy">
          <h1>Payment &amp; <span>Purchase History</span></h1>
          <p>Review your order status and payment records.</p>
        </div>
        <div className="buyer-purchases-hero-art" aria-hidden="true">
          <span className="buyer-hero-orbit buyer-hero-orbit-one" />
          <span className="buyer-hero-orbit buyer-hero-orbit-two" />
          <span className="buyer-hero-book buyer-hero-book-back"><span className="material-symbols-outlined">menu_book</span></span>
          <span className="buyer-hero-book buyer-hero-book-front"><span className="material-symbols-outlined">auto_stories</span></span>
          <span className="buyer-hero-certificate"><span className="material-symbols-outlined">task_alt</span></span>
        </div>
      </header>

      <section className="buyer-purchase-summary" aria-label="Purchase summary">
        <article className="buyer-purchase-stat">
          <span className="buyer-purchase-stat-icon buyer-purchase-stat-icon-green">
            <span className="material-symbols-outlined" aria-hidden="true">shopping_cart</span>
          </span>
          <div className="buyer-purchase-stat-copy">
            <span>Total Orders</span>
            <strong>{loading ? '—' : summary.orderCount.toLocaleString('en-IN')}</strong>
          </div>
          <svg className="buyer-purchase-sparkline" viewBox="0 0 170 54" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 48 C22 45 26 34 44 43 S69 53 89 34 117 45 137 19 156 28 170 8" />
          </svg>
        </article>
        <article className="buyer-purchase-stat">
          <span className="buyer-purchase-stat-icon buyer-purchase-stat-icon-mint">
            <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
          </span>
          <div className="buyer-purchase-stat-copy">
            <span>Completed Purchases</span>
            <strong>{loading ? '—' : summary.completedCount.toLocaleString('en-IN')}</strong>
          </div>
          <svg className="buyer-purchase-sparkline" viewBox="0 0 170 54" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 45 C18 45 29 38 44 47 S69 40 85 29 106 48 124 31 146 16 158 24 164 15 170 13" />
          </svg>
        </article>
        <article className="buyer-purchase-stat buyer-purchase-stat-spend">
          <span className="buyer-purchase-stat-icon buyer-purchase-stat-icon-orange">
            <span className="material-symbols-outlined" aria-hidden="true">account_balance_wallet</span>
          </span>
          <div className="buyer-purchase-stat-copy">
            <span>Total Spent</span>
            <strong>{loading ? '—' : formatPrice(summary.totalPaidPaise)}</strong>
          </div>
          <svg className="buyer-purchase-sparkline" viewBox="0 0 170 54" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 49 C21 43 26 49 42 39 S67 46 84 38 107 47 125 24 148 28 157 19 164 17 170 9" />
          </svg>
        </article>
      </section>

      <section className="buyer-orders-panel" aria-labelledby="buyer-purchase-history-title">
        <div className="buyer-orders-heading">
          <div className="buyer-orders-heading-copy">
            <span className="buyer-orders-heading-accent" aria-hidden="true" />
            <div>
              <h2 id="buyer-purchase-history-title">Your Orders</h2>
              <p>Payment status is verified against your completed purchases.</p>
            </div>
          </div>
          <label className="buyer-order-filter">
            <span className="material-symbols-outlined" aria-hidden="true">filter_list</span>
            <span className="sr-only">Filter orders by payment status</span>
            <select value={statusFilter} onChange={(event) => changeStatusFilter(event.target.value)}>
              <option value="all">All Orders</option>
              <option value="completed">Completed</option>
              <option value="pending">Pending</option>
              <option value="cancelled">Cancelled</option>
            </select>
            <span className="material-symbols-outlined buyer-order-filter-chevron" aria-hidden="true">expand_more</span>
          </label>
        </div>

        {error && (
          <div className="buyer-orders-message buyer-orders-error" role="alert">
            <p>{error}</p>
            <button type="button" className="seller-secondary-link" onClick={retry}>Try again</button>
          </div>
        )}
        {loading ? (
          <div className="buyer-orders-message" role="status">Loading your orders…</div>
        ) : !error && orders.length === 0 ? (
          <div className="buyer-orders-message">
            <span className="material-symbols-outlined" aria-hidden="true">receipt_long</span>
            <p>{statusFilter === 'all' ? 'Your purchases will appear here after checkout.' : `No ${statusLabels[statusFilter]?.toLowerCase() || ''} orders found.`}</p>
            {statusFilter === 'all' && <Link to="/buyer/notes" className="nv-link-primary">Explore marketplace</Link>}
          </div>
        ) : !error && (
          <div className="buyer-orders-table-wrap">
            <table className="buyer-orders-table">
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">Note</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Status</th>
                  <th scope="col">Date</th>
                  <th scope="col"><span className="sr-only">Order actions</span></th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => {
                  const orderId = String(order._id);
                  const isExpanded = expandedOrderId === orderId;
                  return (
                    <OrderRows
                      key={orderId}
                      order={order}
                      orderId={orderId}
                      isExpanded={isExpanded}
                      onToggle={() => setExpandedOrderId(isExpanded ? '' : orderId)}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!loading && !error && pagination?.totalPages > 1 && (
          <div className="seller-pagination" aria-label="Purchase history pages">
            <button
              type="button"
              className="seller-secondary-link"
              onClick={() => changePage(Math.max(1, page - 1))}
              disabled={page <= 1}
            >
              Previous
            </button>
            <span>Page {pagination.page} of {pagination.totalPages}</span>
            <button
              type="button"
              className="seller-secondary-link"
              onClick={() => changePage(Math.min(pagination.totalPages, page + 1))}
              disabled={page >= pagination.totalPages}
            >
              Next
            </button>
          </div>
        )}
      </section>

      <div className="buyer-purchases-footer">
        <span className="material-symbols-outlined" aria-hidden="true">info</span>
        <p>Need help? Visit our <Link to="/buyer/support">Help &amp; Support</Link> section for assistance.</p>
      </div>
    </div>
  );
}

function OrderRows({ order, orderId, isExpanded, onToggle }) {
  const note = order.noteId;
  const sellerName = order.sellerId?.displayName || order.sellerId?.username;
  const promoCode = order.promoCode;

  return (
    <>
      <tr className={isExpanded ? 'is-expanded' : ''}>
        <td className="buyer-order-id">#{orderId.slice(-8).toUpperCase()}</td>
        <td>
          <div className="buyer-order-note">
            <span className="buyer-order-cover">
              {note?.coverImageUrl ? (
                <img src={note.coverImageUrl} alt="" loading="lazy" />
              ) : (
                <span className="material-symbols-outlined" aria-hidden="true">auto_stories</span>
              )}
            </span>
            <span>{note?.title || 'Note unavailable'}</span>
          </div>
        </td>
        <td className="buyer-order-amount">{formatPrice(order.amountPaise)}</td>
        <td><OrderStatus status={order.status} /></td>
        <td className="buyer-order-date">
          <span className="material-symbols-outlined" aria-hidden="true">calendar_month</span>
          {formatDate(order.createdAt)}
        </td>
        <td>
          <button
            type="button"
            className="buyer-order-details"
            aria-expanded={isExpanded}
            aria-controls={`order-details-${orderId}`}
            onClick={onToggle}
          >
            {isExpanded ? 'Hide Details' : 'View Details'}
            <span className="material-symbols-outlined" aria-hidden="true">{isExpanded ? 'expand_less' : 'arrow_forward'}</span>
          </button>
        </td>
      </tr>
      {isExpanded && (
        <tr className="buyer-order-details-row">
          <td colSpan="6">
            <div className="buyer-order-details-content" id={`order-details-${orderId}`}>
              <div><span>Order ID</span><strong>#{orderId.toUpperCase()}</strong></div>
              <div><span>Subject</span><strong>{note?.subject || '—'}</strong></div>
              <div><span>Seller</span><strong>{sellerName || '—'}</strong></div>
              <div><span>Promo code</span><strong>{promoCode || '—'}</strong></div>
              <div><span>Order date</span><strong>{formatDate(order.createdAt)}</strong></div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
