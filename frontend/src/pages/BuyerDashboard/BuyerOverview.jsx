import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { getBuyerNotes, getBuyerOrders } from '../../api/buyer';
import BookCover from '../../components/BookCover';

const formatPrice = (paise = 0) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
}).format(paise / 100);

export default function BuyerOverview() {
  const [notes, setNotes] = useState([]);
  const [selectedSubject, setSelectedSubject] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [purchasedNoteIds, setPurchasedNoteIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([getBuyerNotes(), getBuyerOrders()])
      .then(([catalog, purchases]) => {
        if (!active) return;
        setNotes(catalog.notes || []);
        setPurchasedNoteIds(purchases.purchasedNoteIds || []);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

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
      <section className="nv-hero-banner editorial-hero">
        <div className="nv-hero-content">
          <span className="nv-eyebrow">A MARKETPLACE FOR CURIOUS MINDS</span>
          <h1 className="nv-hero-headline">
            Knowledge<br />
            worth <span>sharing.</span>
          </h1>
          <p className="nv-hero-subhead">
            Discover quality study material from learners who build. Find your next breakthrough, one page at a time.
          </p>
          <div className="editorial-hero-actions">
            <Link to="/buyer/notes" className="nv-btn-primary">
              Explore marketplace
              <span className="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
            </Link>
            <Link to="/buyer/notes?view=library" className="editorial-secondary-link">
              My library
            </Link>
          </div>
          <div className="editorial-hero-note">
            <span className="material-symbols-outlined" aria-hidden="true">menu_book</span>
            <span>Notes made better, together.</span>
          </div>
        </div>
        <div className="editorial-hero-art" aria-label="Featured study material">
          {notes[0] ? (
            <article className="editorial-featured-book">
              <BookCover
                src={notes[0].coverImageUrl}
                title={notes[0].title}
                subject={notes[0].subject}
                fileSize={notes[0].fileSize}
              />
              <div>
                <span>FEATURED NOTE</span>
                <strong>{notes[0].title}</strong>
                <small>{notes[0].subject}</small>
              </div>
            </article>
          ) : (
            <div className="editorial-hero-empty" aria-hidden="true">
              <span className="material-symbols-outlined">auto_stories</span>
              <span>{loading ? 'Opening the library…' : 'A new chapter starts here.'}</span>
            </div>
          )}
        </div>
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
                  <BookCover
                    src={note.coverImageUrl}
                    title={note.title}
                    subject={note.subject}
                    fileSize={note.fileSize}
                    className="nv-note-card-cover"
                  />
                  <div className="nv-note-card-header">
                    <span className="nv-badge-cat">{note.subject || 'Notes'}</span>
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
