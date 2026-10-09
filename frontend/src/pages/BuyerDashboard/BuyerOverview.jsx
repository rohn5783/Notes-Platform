import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getBuyerNotes, getBuyerOrders } from '../../api/buyer';

export default function BuyerOverview() {
  const [summary, setSummary] = useState({ noteCount: null, completedCount: null });
  const [latestNotes, setLatestNotes] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([getBuyerNotes(), getBuyerOrders()])
      .then(([catalog, purchases]) => {
        if (active) {
          setSummary({
            noteCount: catalog.notes.length,
            completedCount: purchases.orders.filter((order) => order.status === 'completed').length,
          });
          setLatestNotes(catalog.notes.slice(0, 3));
        }
      })
      .catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, []);

  return (
    <div className="seller-page">
      <div className="seller-page-heading">
        <div>
          <p className="seller-eyebrow">Buyer dashboard</p>
          <h1>Your study space</h1>
          <p className="seller-muted">Browse study notes and manage your account.</p>
        </div>
        <Link className="seller-primary-link" to="/buyer/notes">Browse notes</Link>
      </div>

      {error && <p className="seller-alert" role="alert">{error}</p>}
      <div className="seller-stat-grid">
        <section className="seller-stat-card">
          <span>Available notes</span>
          <strong>{summary.noteCount ?? '—'}</strong>
          <Link to="/buyer/notes">Explore catalog</Link>
        </section>
        <section className="seller-stat-card">
          <span>Completed purchases</span>
          <strong>{summary.completedCount ?? '—'}</strong>
          <Link to="/buyer/notes">View purchased notes</Link>
        </section>
      </div>

      <section className="seller-panel buyer-welcome-panel">
        <div>
          <p className="seller-eyebrow">Find your next resource</p>
          <h2>Notes uploaded by the seller appear in your catalog.</h2>
          <p className="seller-muted">New notes are listed after the seller uploads and publishes a PDF.</p>
        </div>
        <Link className="seller-button-primary" to="/buyer/notes">Go to Buy notes</Link>
      </section>

      {latestNotes.length > 0 && (
        <section className="buyer-latest-section" aria-labelledby="latest-notes-title">
          <div className="seller-section-heading">
            <h2 id="latest-notes-title">Recently published</h2>
            <Link to="/buyer/notes">View all notes</Link>
          </div>
          <div className="buyer-latest-list">
            {latestNotes.map((note) => (
              <article className="buyer-latest-note" key={note._id}>
                <div>
                  <strong>{note.title}</strong>
                  <span>{note.subject} · {note.sellerId?.displayName || note.sellerId?.username || 'Seller'}</span>
                </div>
                <Link to="/buyer/notes">View</Link>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
