import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createSellerNote,
  deleteSellerNote,
  getSellerNotes,
  uploadSellerDemoFile,
  uploadSellerNoteFile,
} from '../../api/seller';
import { apiUrl } from '../../api/base';
import { formatInrFromPaise as money, parseInrToPaise } from '../../api/money';

const emptyForm = {
  title: '',
  subject: '',
  description: '',
  price: '',
  promoCode: '',
  discountPercent: '',
};

export default function SellerNotes() {
  const [notes, setNotes] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [file, setFile] = useState(null);
  const [demoFile, setDemoFile] = useState(null);
  const [draftNoteId, setDraftNoteId] = useState('');
  const [mainFileUploaded, setMainFileUploaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notesLoading, setNotesLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const fileInputRef = useRef(null);
  const demoFileInputRef = useRef(null);

  const loadNotes = useCallback(async () => {
    const data = await getSellerNotes();
    setNotes(data.notes || []);
  }, []);

  useEffect(() => {
    let active = true;
    getSellerNotes()
      .then((data) => {
        if (active) setNotes(data.notes || []);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setNotesLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function handleFileSelect(selectedFile) {
    if (!selectedFile) return;
    if (selectedFile.type !== 'application/pdf' && !selectedFile.name.toLowerCase().endsWith('.pdf')) {
      setError('Please select a PDF document.');
      return;
    }
    if (selectedFile.size > 10 * 1024 * 1024) {
      setError('The PDF must be 10 MB or smaller.');
      return;
    }
    setError('');
    setFile(selectedFile);
  }

  function handleDemoFileSelect(selectedFile) {
    if (!selectedFile) return;
    if (selectedFile.type !== 'application/pdf' && !selectedFile.name.toLowerCase().endsWith('.pdf')) {
      setError('Please select a PDF demo document.');
      return;
    }
    if (selectedFile.size > 10 * 1024 * 1024) {
      setError('The demo PDF must be 10 MB or smaller.');
      return;
    }
    setError('');
    setDemoFile(selectedFile);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setNotice('');

    const pricePaise = parseInrToPaise(form.price);
    if (pricePaise === null) {
      setError('Enter a valid price in rupees. Use 0 for a free note.');
      return;
    }
    if (!file) {
      setError('Attach a PDF before publishing.');
      return;
    }
    if (Boolean(form.promoCode.trim()) !== Boolean(form.discountPercent.trim())) {
      setError('Enter both the promo code and its discount percentage, or leave both blank.');
      return;
    }

    setLoading(true);
    try {
      let noteId = draftNoteId;
      if (!noteId) {
        const created = await createSellerNote({
          title: form.title.trim(),
          subject: form.subject.trim(),
          description: form.description.trim(),
          pricePaise,
          promoCode: form.promoCode.trim().toUpperCase(),
          discountPercent: form.discountPercent ? Number(form.discountPercent) : null,
        });
        noteId = created.note._id;
        setDraftNoteId(noteId);
        setMainFileUploaded(false);
      }

      if (!mainFileUploaded) {
        await uploadSellerNoteFile(noteId, file);
        setMainFileUploaded(true);
      }
      if (demoFile) await uploadSellerDemoFile(noteId, demoFile);
      setNotice(demoFile
        ? 'Your full note and free demo are published in the marketplace.'
        : 'Your note is published in the marketplace.');
      setForm(emptyForm);
      setFile(null);
      setDemoFile(null);
      setDraftNoteId('');
      setMainFileUploaded(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (demoFileInputRef.current) demoFileInputRef.current.value = '';
      await loadNotes();
    } catch (requestError) {
      setError(requestError.message);
      await loadNotes().catch(() => {});
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(noteId) {
    if (!window.confirm('Remove this note from the marketplace? Buyers who already purchased it will keep access.')) return;
    setError('');
    setNotice('');
    try {
      const result = await deleteSellerNote(noteId);
      setNotice(result.message || 'Note removed.');
      await loadNotes();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  const publishedNotes = notes.filter((note) => note.status === 'published');
  const previewPricePaise = parseInrToPaise(form.price);
  const discountPercent = Number(form.discountPercent);
  const discountedPricePaise = previewPricePaise === null || !Number.isInteger(discountPercent)
    ? null
    : Math.floor(previewPricePaise * (100 - discountPercent) / 100);

  return (
    <div className="seller-page nv-upload-page">
      <div className="seller-page-heading nv-dash-header">
        <div>
          <span className="nv-eyebrow">CREATOR STUDIO</span>
          <h1 className="nv-page-title">Upload & sell notes</h1>
          <p className="seller-muted">Add your study notes and see the marketplace preview update as you type.</p>
        </div>
      </div>

      {error && <p className="seller-alert" role="alert">{error}</p>}
      {notice && <p className="seller-success" role="status">{notice}</p>}

      <div className="nv-upload-grid">
        <section className="nv-upload-form-panel" aria-labelledby="note-form-title">
          <h2 className="nv-panel-title" id="note-form-title">Note details</h2>
          <form onSubmit={handleSubmit} className="nv-form">
            <div className="nv-form-group">
              <label htmlFor="note-title">Note title</label>
              <input
                id="note-title"
                type="text"
                value={form.title}
                maxLength={120}
                placeholder="Enter the title"
                onChange={(event) => setForm({ ...form, title: event.target.value })}
                required
              />
            </div>

            <div className="nv-form-group">
              <label htmlFor="note-subject">Subject or category</label>
              <input
                id="note-subject"
                type="text"
                value={form.subject}
                maxLength={80}
                placeholder="Enter a subject"
                onChange={(event) => setForm({ ...form, subject: event.target.value })}
                required
              />
            </div>

            <div className="nv-form-group">
              <label htmlFor="note-description">Description</label>
              <textarea
                id="note-description"
                rows={5}
                value={form.description}
                maxLength={1000}
                placeholder="Describe what these notes cover"
                onChange={(event) => setForm({ ...form, description: event.target.value })}
              />
              <span className="nv-field-hint">{form.description.length}/1000</span>
            </div>

            <div className="nv-form-group">
              <label htmlFor="note-price">Price (INR)</label>
              <div className="nv-price-input-wrap">
                <span className="nv-currency-symbol" aria-hidden="true">₹</span>
                <input
                  id="note-price"
                  type="number"
                  min="0"
                  max="1000000"
                  step="0.01"
                  inputMode="decimal"
                  value={form.price}
                  placeholder="0.00"
                  onChange={(event) => setForm({ ...form, price: event.target.value })}
                  required
                />
              </div>
            </div>

            <div className="nv-form-row">
              <div className="nv-form-group">
                <label htmlFor="note-promo-code">Promo code <span className="seller-muted">(optional)</span></label>
                <input
                  id="note-promo-code"
                  type="text"
                  value={form.promoCode}
                  maxLength={32}
                  autoCapitalize="characters"
                  placeholder="e.g. STUDY10"
                  onChange={(event) => setForm({ ...form, promoCode: event.target.value.toUpperCase() })}
                />
              </div>
              <div className="nv-form-group">
                <label htmlFor="note-discount">Discount %</label>
                <input
                  id="note-discount"
                  type="number"
                  min="1"
                  max="100"
                  step="1"
                  value={form.discountPercent}
                  placeholder="1–100"
                  onChange={(event) => setForm({ ...form, discountPercent: event.target.value })}
                  disabled={!form.promoCode.trim()}
                />
              </div>
            </div>
            <span className="nv-field-hint">The discount is calculated and checked by the server at checkout.</span>

            <div className="nv-form-group">
              <label htmlFor="note-pdf">Full note PDF</label>
              <input
                ref={fileInputRef}
                id="note-pdf"
                type="file"
                accept="application/pdf,.pdf"
                onChange={(event) => handleFileSelect(event.target.files?.[0])}
                required
              />
              <span className="nv-field-hint">
                {file
                  ? `${file.name} · ${(file.size / (1024 * 1024)).toFixed(2)} MB`
                  : 'Required · PDF only, up to 10 MB.'}
              </span>
            </div>

            <div className="nv-form-group">
              <label htmlFor="note-demo-pdf">Demo PDF <span className="seller-muted">(optional)</span></label>
              <input
                ref={demoFileInputRef}
                id="note-demo-pdf"
                type="file"
                accept="application/pdf,.pdf"
                onChange={(event) => handleDemoFileSelect(event.target.files?.[0])}
              />
              <span className="nv-field-hint">
                {demoFile
                  ? `${demoFile.name} · ${(demoFile.size / (1024 * 1024)).toFixed(2)} MB`
                  : 'Separate sample PDF, 1–5 pages and up to 10 MB. Buyers can preview it free.'}
              </span>
            </div>

            <button type="submit" className="nv-btn-primary nv-btn-large" disabled={loading}>
              <span className={`material-symbols-outlined${loading ? ' nv-spin' : ''}`}>
                {loading ? 'progress_activity' : 'publish'}
              </span>
              <span>
                {loading
                  ? (demoFile ? 'Uploading PDFs…' : draftNoteId ? 'Uploading PDF…' : 'Creating draft…')
                  : draftNoteId
                    ? 'Retry upload'
                    : demoFile ? 'Publish note + free demo' : 'Publish note'}
              </span>
            </button>
          </form>
        </section>

        <aside className="nv-preview-panel" aria-label="Marketplace preview">
          <div className="nv-preview-header">
            <span className="nv-preview-badge">
              <span className="material-symbols-outlined" aria-hidden="true">visibility</span>
              Preview
            </span>
            <span className="seller-muted">Marketplace listing</span>
          </div>
          <article className="nv-preview-card">
            <div className="nv-card-top">
              <span className="nv-badge-cat">{form.subject || 'Subject'}</span>
              <span className="nv-badge-file">{file ? 'PDF attached' : 'PDF'}</span>
            </div>
            <h2 className="nv-preview-title">{form.title.trim() || 'Note title'}</h2>
            <p className="nv-preview-description">
              {form.description.trim() || 'Your description will appear here.'}
            </p>
            <div className="nv-preview-footer">
              <div className="nv-preview-price-wrap">
                {discountedPricePaise !== null ? (
                  <>
                    <span className="nv-preview-price-label">Promo price</span>
                    <strong className="nv-preview-price">{money(discountedPricePaise)}</strong>
                    {previewPricePaise !== null && (
                      <small className="seller-muted">
                        {money(previewPricePaise)} · {discountPercent}% off
                      </small>
                    )}
                  </>
                ) : (
                  <>
                    <span className="nv-preview-price-label">Price</span>
                    <strong className="nv-preview-price">
                      {previewPricePaise === null ? '—' : previewPricePaise === 0 ? 'Free' : money(previewPricePaise)}
                    </strong>
                  </>
                )}
              </div>
              <span className="nv-btn-preview-buy" aria-hidden="true">Buy note</span>
            </div>
            {form.promoCode.trim() && (
              <p className="nv-preview-promo">
                Code <strong>{form.promoCode.toUpperCase()}</strong>
              </p>
            )}
          </article>
        </aside>
      </div>

      <section className="nv-panel nv-published-section">
        <div className="nv-panel-header">
          <div>
            <h2 className="nv-panel-title">Your notes</h2>
            <p className="nv-panel-subtitle">Published notes and drafts from your account.</p>
          </div>
          <span className="nv-counter-pill">
            {notesLoading ? 'Loading…' : `${publishedNotes.length} published`}
          </span>
        </div>

        {notesLoading ? (
          <div className="seller-empty-state nv-empty-box" role="status">Loading your notes…</div>
        ) : notes.length === 0 ? (
          <div className="seller-empty-state nv-empty-box">Your published notes will appear here.</div>
        ) : (
          <div className="seller-table-wrap">
            <table className="seller-table nv-table">
              <thead>
                <tr><th>Title</th><th>Price</th><th>Promo</th><th>Status</th><th>Published</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {notes.map((note) => (
                  <tr key={note._id}>
                    <td className="nv-note-cell"><strong>{note.title}</strong><small className="seller-muted">{note.subject}</small></td>
                    <td className="nv-price-cell">{money(note.pricePaise)}</td>
                    <td>{note.promoCode ? `${note.promoCode} · ${note.discountPercent}%` : '—'}</td>
                    <td><span className={`seller-status ${note.status}`}>{note.status}</span></td>
                    <td className="seller-muted">
                      {note.status === 'published' && note.updatedAt
                        ? new Date(note.updatedAt).toLocaleDateString()
                        : '—'}
                    </td>
                    <td>
                      <div className="nv-row-actions">
                        {note.status === 'published' && (
                          <a
                            href={apiUrl(`/seller/notes/${encodeURIComponent(note._id)}/file`)}
                            className="nv-action-link"
                            target="_blank"
                            rel="noopener noreferrer"
                          >Preview PDF</a>
                        )}
                        {note.status !== 'archived' && <button type="button" className="nv-action-del" onClick={() => handleDelete(note._id)} aria-label={`Remove ${note.title} from marketplace`}>
                          <span className="material-symbols-outlined" aria-hidden="true">delete</span>
                        </button>}
                      </div>
                    </td>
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
