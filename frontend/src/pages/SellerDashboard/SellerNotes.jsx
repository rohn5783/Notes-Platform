import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createSellerNote,
  deleteSellerNote,
  getSellerNotes,
  uploadSellerNoteFile,
} from '../../api/seller';

const money = (cents) => new Intl.NumberFormat(undefined, {
  style: 'currency',
  currency: 'INR',
}).format(cents / 100);

function parsePriceCents(value) {
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(value)) return null;
  const [rupees, paise = ''] = value.split('.');
  return Number(rupees) * 100 + Number(paise.padEnd(2, '0'));
}

export default function SellerNotes() {
  const [notes, setNotes] = useState([]);
  const [form, setForm] = useState({ title: '', subject: '', description: '', price: '' });
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const formElement = useRef(null);

  const loadNotes = useCallback(async () => {
    const data = await getSellerNotes();
    setNotes(data.notes);
  }, []);

  useEffect(() => {
    let active = true;
    getSellerNotes()
      .then((data) => { if (active) setNotes(data.notes); })
      .catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    const priceCents = parsePriceCents(form.price);
    if (priceCents === null) {
      setError('Enter a price with up to two decimal places.');
      return;
    }
    if (!file || file.type !== 'application/pdf' || file.size > 10 * 1024 * 1024) {
      setError('Choose a PDF file no larger than 10 MB.');
      return;
    }

    setLoading(true);
    try {
      const created = await createSellerNote({
        title: form.title,
        subject: form.subject,
        description: form.description,
        priceCents,
      });
      await uploadSellerNoteFile(created.note._id, file);
      setForm({ title: '', subject: '', description: '', price: '' });
      setFile(null);
      formElement.current?.reset();
      setNotice('Your note was uploaded and published.');
      await loadNotes();
    } catch (requestError) {
      setError(requestError.message);
      await loadNotes().catch(() => {});
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(noteId) {
    if (!window.confirm('Delete this note and its uploaded PDF?')) return;
    setError('');
    try {
      await deleteSellerNote(noteId);
      setNotes((current) => current.filter((note) => note._id !== noteId));
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return (
    <div className="seller-page">
      <div className="seller-page-heading">
        <div>
          <p className="seller-eyebrow">Your catalog</p>
          <h1>Upload notes</h1>
          <p className="seller-muted">Create a note listing and attach a PDF. PDFs are limited to 10 MB.</p>
        </div>
      </div>

      {error && <p className="seller-alert" role="alert">{error}</p>}
      {notice && <p className="seller-success" role="status">{notice}</p>}

      <section className="seller-panel">
        <h2>New note</h2>
        <form ref={formElement} className="seller-form" onSubmit={handleSubmit}>
          <label>
            Title
            <input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} maxLength={120} required />
          </label>
          <label>
            Subject
            <input value={form.subject} onChange={(event) => setForm({ ...form, subject: event.target.value })} maxLength={80} required />
          </label>
          <label>
            Price (INR)
            <input inputMode="decimal" placeholder="0.00" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} required />
          </label>
          <label className="seller-form-wide">
            Description
            <textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} maxLength={1000} rows={4} />
          </label>
          <label className="seller-form-wide">
            PDF file
            <input
              type="file"
              accept="application/pdf,.pdf"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              required
            />
          </label>
          <div className="seller-form-wide seller-form-actions">
            <button className="seller-button-primary" type="submit" disabled={loading}>
              {loading ? 'Uploading…' : 'Publish note'}
            </button>
          </div>
        </form>
      </section>

      <section className="seller-section">
        <div className="seller-section-heading">
          <h2>Your notes</h2>
          <span>{notes.length} items</span>
        </div>
        {notes.length === 0 ? (
          <div className="seller-empty-state">You haven’t uploaded any notes yet.</div>
        ) : (
          <div className="seller-table-wrap">
            <table className="seller-table">
              <thead><tr><th>Note</th><th>Price</th><th>Status</th><th>Added</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {notes.map((note) => (
                  <tr key={note._id}>
                    <td><strong>{note.title}</strong><small>{note.subject}</small></td>
                    <td>{money(note.priceCents)}</td>
                    <td><span className={`seller-status ${note.status}`}>{note.status}</span></td>
                    <td>{new Date(note.createdAt).toLocaleDateString()}</td>
                    <td className="seller-row-actions">
                      {note.status === 'published' && (
                        <a href={`/api/seller/notes/${encodeURIComponent(note._id)}/file`}>PDF</a>
                      )}
                      <button type="button" onClick={() => handleDelete(note._id)}>Delete</button>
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
