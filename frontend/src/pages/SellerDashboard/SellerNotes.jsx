import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  createSellerNote,
  deleteSellerNote,
  deleteSellerNoteCover,
  getSellerNotes,
  updateSellerNote,
  uploadSellerNoteCover,
  uploadSellerDemoFile,
  uploadSellerNoteFile,
} from '../../api/seller';
import { apiUrl } from '../../api/base';
import { formatInrFromPaise as money, parseInrToPaise } from '../../api/money';
import BookCover from '../../components/BookCover';

const emptyForm = {
  title: '',
  subject: '',
  description: '',
  price: '',
  promoCode: '',
  discountPercent: '',
};

export default function SellerNotes() {
  const [searchParams] = useSearchParams();
  const searchQuery = (searchParams.get('search') || '').trim().toLowerCase();
  const [notes, setNotes] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [file, setFile] = useState(null);
  const [demoFile, setDemoFile] = useState(null);
  const [coverFile, setCoverFile] = useState(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState('');
  const [savedCoverUrl, setSavedCoverUrl] = useState('');
  const [coverUploaded, setCoverUploaded] = useState(false);
  const [removeCover, setRemoveCover] = useState(false);
  const [editingNote, setEditingNote] = useState(null);
  const [draftNoteId, setDraftNoteId] = useState('');
  const [mainFileUploaded, setMainFileUploaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notesLoading, setNotesLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const fileInputRef = useRef(null);
  const demoFileInputRef = useRef(null);
  const coverFileInputRef = useRef(null);
  const coverPreviewUrlRef = useRef('');

  useEffect(() => () => {
    if (coverPreviewUrlRef.current) URL.revokeObjectURL(coverPreviewUrlRef.current);
  }, []);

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

  function handleCoverFileSelect(selectedFile) {
    if (!selectedFile) return;
    const acceptedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    const acceptedExtension = /\.(jpe?g|png|webp)$/i.test(selectedFile.name);
    if (!acceptedTypes.includes(selectedFile.type) && !acceptedExtension) {
      setError('Choose a JPG, PNG, or WebP cover image.');
      if (coverFileInputRef.current) coverFileInputRef.current.value = '';
      return;
    }
    if (selectedFile.size > 5 * 1024 * 1024) {
      setError('The cover image must be 5 MB or smaller.');
      if (coverFileInputRef.current) coverFileInputRef.current.value = '';
      return;
    }
    if (coverPreviewUrlRef.current) URL.revokeObjectURL(coverPreviewUrlRef.current);
    const previewUrl = URL.createObjectURL(selectedFile);
    coverPreviewUrlRef.current = previewUrl;
    setCoverPreviewUrl(previewUrl);
    setCoverFile(selectedFile);
    setCoverUploaded(false);
    setRemoveCover(false);
    setError('');
  }

  function clearCoverSelection() {
    if (coverPreviewUrlRef.current) URL.revokeObjectURL(coverPreviewUrlRef.current);
    coverPreviewUrlRef.current = '';
    setCoverPreviewUrl('');
    setCoverFile(null);
    setCoverUploaded(false);
    setRemoveCover(false);
    if (coverFileInputRef.current) coverFileInputRef.current.value = '';
  }

  function removeCurrentCover() {
    if (coverPreviewUrlRef.current) URL.revokeObjectURL(coverPreviewUrlRef.current);
    coverPreviewUrlRef.current = '';
    setCoverPreviewUrl('');
    setCoverFile(null);
    setCoverUploaded(false);
    setRemoveCover(true);
    if (coverFileInputRef.current) coverFileInputRef.current.value = '';
  }

  function clearForm() {
    setForm(emptyForm);
    setFile(null);
    setDemoFile(null);
    setDraftNoteId('');
    setMainFileUploaded(false);
    setEditingNote(null);
    setSavedCoverUrl('');
    setCoverUploaded(false);
    setRemoveCover(false);
    if (coverPreviewUrlRef.current) URL.revokeObjectURL(coverPreviewUrlRef.current);
    coverPreviewUrlRef.current = '';
    setCoverPreviewUrl('');
    setCoverFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (demoFileInputRef.current) demoFileInputRef.current.value = '';
    if (coverFileInputRef.current) coverFileInputRef.current.value = '';
  }

  function startEditing(note) {
    clearForm();
    setEditingNote(note);
    setSavedCoverUrl(note.coverImageUrl || '');
    setForm({
      title: note.title,
      subject: note.subject,
      description: note.description || '',
      price: (note.pricePaise / 100).toFixed(2),
      promoCode: note.promoCode || '',
      discountPercent: note.discountPercent ? String(note.discountPercent) : '',
    });
    setError('');
    setNotice('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function notePayload(pricePaise) {
    return {
      title: form.title.trim(),
      subject: form.subject.trim(),
      description: form.description.trim(),
      pricePaise,
      promoCode: form.promoCode.trim().toUpperCase(),
      discountPercent: form.discountPercent ? Number(form.discountPercent) : null,
    };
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
    if (!editingNote && !file && !mainFileUploaded) {
      setError('Attach a PDF before publishing.');
      return;
    }
    if (Boolean(form.promoCode.trim()) !== Boolean(form.discountPercent.trim())) {
      setError('Enter both the promo code and its discount percentage, or leave both blank.');
      return;
    }

    setLoading(true);
    try {
      if (editingNote) {
        await updateSellerNote(editingNote._id, notePayload(pricePaise));
        if (coverFile && !coverUploaded) {
          const result = await uploadSellerNoteCover(editingNote._id, coverFile);
          setSavedCoverUrl(result.coverImageUrl);
          setCoverUploaded(true);
          setRemoveCover(false);
        } else if (removeCover) {
          await deleteSellerNoteCover(editingNote._id);
        }
        setNotice('Your note details and cover have been updated.');
        clearForm();
        await loadNotes();
        return;
      }

      let noteId = draftNoteId;
      if (!noteId) {
        const created = await createSellerNote(notePayload(pricePaise));
        noteId = created.note._id;
        setDraftNoteId(noteId);
        setMainFileUploaded(false);
      } else {
        await updateSellerNote(noteId, notePayload(pricePaise));
      }

      if (coverFile && !coverUploaded) {
        const result = await uploadSellerNoteCover(noteId, coverFile);
        setSavedCoverUrl(result.coverImageUrl);
        setCoverUploaded(true);
        setRemoveCover(false);
      } else if (removeCover && savedCoverUrl) {
        await deleteSellerNoteCover(noteId);
        setSavedCoverUrl('');
        setRemoveCover(false);
      }

      if (!mainFileUploaded) {
        await uploadSellerNoteFile(noteId, file);
        setMainFileUploaded(true);
      }
      if (demoFile) await uploadSellerDemoFile(noteId, demoFile);
      setNotice(demoFile
        ? 'Your full note and free demo are published in the marketplace.'
        : 'Your note is published in the marketplace.');
      clearForm();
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
  const visibleNotes = notes.filter((note) =>
    [note.title, note.subject, note.description].some((value) =>
      value?.toLowerCase().includes(searchQuery),
    ),
  );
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
          <h2 className="nv-panel-title" id="note-form-title">
            {editingNote ? 'Edit note details' : 'Note details'}
          </h2>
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
              <label htmlFor="note-cover">Ebook cover image <span className="seller-muted">(optional)</span></label>
              <label className="nv-cover-picker" htmlFor="note-cover">
                <input
                  ref={coverFileInputRef}
                  id="note-cover"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                  className="sr-only"
                  onChange={(event) => handleCoverFileSelect(event.target.files?.[0])}
                />
                <span className="nv-cover-picker-info">
                  <span className="material-symbols-outlined" aria-hidden="true">image</span>
                  <span>
                    {coverFile
                      ? `${coverFile.name} · ${(coverFile.size / (1024 * 1024)).toFixed(2)} MB`
                      : 'JPG, PNG, or WebP · up to 5 MB (16:9 recommended)'}
                  </span>
                </span>
                <span className="nv-cover-picker-cta">Choose file</span>
              </label>
              <span className="nv-field-hint">
                A generated minimal cover appears when omitted.
              </span>
              {(coverFile || editingNote?.coverImageUrl || savedCoverUrl) && (
                <button
                  className="nv-cover-remove"
                  type="button"
                  onClick={removeCover
                    ? () => setRemoveCover(false)
                    : coverFile ? clearCoverSelection : removeCurrentCover}
                  disabled={loading}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    {removeCover || coverFile ? 'undo' : 'delete'}
                  </span>
                  {removeCover
                    ? 'Keep current cover'
                    : coverFile ? 'Discard selected image' : 'Remove current cover'}
                </button>
              )}
            </div>

            {!editingNote && (
              <div className="nv-file-row">
                <label className={`nv-file-drop${file || mainFileUploaded ? ' has-file' : ''}`} htmlFor="note-pdf">
                  <input
                    ref={fileInputRef}
                    id="note-pdf"
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(event) => handleFileSelect(event.target.files?.[0])}
                    required={!mainFileUploaded}
                  />
                  <span className="nv-file-drop-icon" aria-hidden="true">
                    <span className="material-symbols-outlined">{file || mainFileUploaded ? 'task' : 'upload_file'}</span>
                  </span>
                  <strong>Full note PDF</strong>
                  <small>
                    {file
                      ? `${file.name} · ${(file.size / (1024 * 1024)).toFixed(2)} MB`
                      : mainFileUploaded
                        ? 'Uploaded · ready to publish'
                        : 'Required · up to 10 MB'}
                  </small>
                </label>

                <label className={`nv-file-drop${demoFile ? ' has-file' : ''}`} htmlFor="note-demo-pdf">
                  <input
                    ref={demoFileInputRef}
                    id="note-demo-pdf"
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(event) => handleDemoFileSelect(event.target.files?.[0])}
                  />
                  <span className="nv-file-drop-icon" aria-hidden="true">
                    <span className="material-symbols-outlined">{demoFile ? 'task' : 'picture_as_pdf'}</span>
                  </span>
                  <strong>Demo PDF</strong>
                  <small>
                    {demoFile
                      ? `${demoFile.name} · ${(demoFile.size / (1024 * 1024)).toFixed(2)} MB`
                      : 'Optional · 1–5 pages'}
                  </small>
                </label>
              </div>
            )}

            <button type="submit" className="nv-btn-primary nv-btn-large" disabled={loading}>
              <span className={`material-symbols-outlined${loading ? ' nv-spin' : ''}`}>
                {loading ? 'progress_activity' : 'publish'}
              </span>
              <span>
                {loading
                  ? (editingNote ? 'Saving changes…' : demoFile ? 'Uploading files…' : draftNoteId ? 'Uploading note…' : 'Creating note…')
                  : editingNote
                    ? 'Save changes'
                    : draftNoteId
                    ? 'Retry upload'
                    : demoFile ? 'Publish note + free demo' : 'Publish note'}
              </span>
            </button>
            {editingNote && (
              <button
                type="button"
                className="nv-btn-cancel-edit"
                onClick={clearForm}
                disabled={loading}
              >
                Cancel editing
              </button>
            )}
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
            <BookCover
              key={coverPreviewUrl || (removeCover ? 'removed' : savedCoverUrl || editingNote?.coverImageUrl) || 'fallback'}
              src={coverPreviewUrl || (removeCover ? '' : savedCoverUrl || editingNote?.coverImageUrl)}
              title={form.title.trim() || 'Note title'}
              subject={form.subject || 'Subject'}
              fileSize={file?.size || 0}
              className="seller-book-cover"
            />
            <div className="nv-card-top">
              <span className="nv-badge-cat">{form.subject || 'Subject'}</span>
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
                {visibleNotes.length === 0 ? (
                  <tr><td colSpan="6" className="seller-muted">
                    {searchQuery ? 'No notes match this search.' : 'No notes yet.'}
                  </td></tr>
                ) : visibleNotes.map((note) => (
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
                        {note.status !== 'archived' && (
                          <button
                            type="button"
                            className="nv-action-edit"
                            onClick={() => startEditing(note)}
                            aria-label={`Edit ${note.title}`}
                          >
                            <span className="material-symbols-outlined" aria-hidden="true">edit</span>
                          </button>
                        )}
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
