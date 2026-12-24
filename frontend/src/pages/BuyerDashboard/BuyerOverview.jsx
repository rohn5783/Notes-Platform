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
          <span className="nv-hero-pill">
            <span className="nv-hero-dot" aria-hidden="true" />
            A MARKETPLACE FOR CURIOUS MINDS
          </span>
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
            <Link to="/buyer/notes?view=library" className="seller-secondary-link">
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
              <div className="editorial-featured-head">
                <span className="editorial-featured-label">FEATURED NOTE</span>
                <span className="editorial-featured-tag">Featured</span>
              </div>
              <BookCover
                src={notes[0].coverImageUrl}
                title={notes[0].title}
                subject={notes[0].subject}
                fileSize={notes[0].fileSize}
              />
              <div className="editorial-featured-meta">
                <strong>{notes[0].title}</strong>
                <div className="editorial-featured-foot">
                  <span className="nv-badge-cat">{notes[0].subject || 'Notes'}</span>
                  <span className="editorial-featured-price">
                    {notes[0].pricePaise === 0 ? 'Free' : formatPrice(notes[0].pricePaise)}
                  </span>
                </div>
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
            <div className="nv-inline-search">
              <span className="material-symbols-outlined" aria-hidden="true">search</span>
              <label className="sr-only" htmlFor="buyer-note-search">Search notes</label>
              <input
                id="buyer-note-search"
                type="search"
                placeholder="Filter notes…"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
              />
            </div>
            <label className="sr-only" htmlFor="buyer-subject-filter">Filter by subject</label>
            <select id="buyer-subject-filter" value={selectedSubject} onChange={(event) => setSelectedSubject(event.target.value)}>
              <option value="">All subjects</option>
              {subjects.map((subject) => <option key={subject} value={subject}>{subject}</option>)}
            </select>
          </div>
        </div>

        {error && <p className="seller-alert" role="alert">{error}</p>}
        {loading ? (
          <div className="buyer-note-grid nv-cards-grid" role="status" aria-label="Loading published notes">
            {[0, 1, 2].map((item) => (
              <div className="nv-skeleton-card" key={item} aria-hidden="true">
                <div className="np-skeleton nv-skeleton-cover" />
                <div className="np-skeleton nv-skeleton-line" style={{ width: '38%' }} />
                <div className="np-skeleton nv-skeleton-line" style={{ width: '82%' }} />
                <div className="np-skeleton nv-skeleton-line" style={{ width: '64%' }} />
              </div>
            ))}
          </div>
        ) : filteredNotes.length === 0 ? (
          <div className="seller-empty-state nv-empty-box">
            <span className="material-symbols-outlined" style={{ fontSize: 38, opacity: 0.5 }} aria-hidden="true">auto_stories</span>
            <span>{notes.length ? 'No notes match this search.' : 'There are no published notes yet.'}</span>
          </div>
        ) : (
          <div className="buyer-note-grid nv-cards-grid">
            {filteredNotes.slice(0, 6).map((note) => {
              const purchased = purchasedNotes.has(note._id);
              const sellerName = note.sellerId?.displayName || note.sellerId?.username || 'Seller';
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
                    {purchased && <span className="nv-badge-owned">Owned</span>}
                  </div>
                  <h3 className="nv-note-card-title">{note.title}</h3>
                  <p className="nv-note-card-desc">{note.description || 'No description provided.'}</p>
                  <div className="nv-note-card-meta">
                    <div className="nv-meta-row">
                      <span className="nv-meta-avatar" aria-hidden="true">{sellerName.slice(0, 1).toUpperCase()}</span>
                      <span className="nv-meta-seller">{sellerName}</span>
                    </div>
                  </div>
                  <div className="nv-note-card-footer">
                    <div className="nv-note-price-wrap">
                      <span className="nv-note-price-label">Price</span>
                      <strong className="nv-note-price-val">{note.pricePaise === 0 ? 'Free' : formatPrice(note.pricePaise)}</strong>
                    </div>
                    <Link className={purchased ? 'nv-btn-download' : 'nv-btn-buy'} to={purchased ? '/buyer/notes?view=library' : '/buyer/notes'}>
                      <span className="material-symbols-outlined" aria-hidden="true">{purchased ? 'menu_book' : 'arrow_forward'}</span>
                      {purchased ? 'My notes' : 'View note'}
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        {!loading && filteredNotes.length > 6 && (
          <div className="nv-catalog-more">
            <Link to="/buyer/notes" className="seller-secondary-link">
              Browse all {filteredNotes.length} notes
              <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: 16 }}>arrow_forward</span>
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
