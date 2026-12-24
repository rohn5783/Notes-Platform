import { useState } from 'react';
import { sendBuyerSupportRequest } from '../../api/buyer';
import WhatsAppContactCard from '../../components/WhatsAppContactCard';

export default function BuyerSupport({ whatsappSupportPhone = '' }) {
  const [form, setForm] = useState({ subject: '', message: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const data = await sendBuyerSupportRequest(form);
      setForm({ subject: '', message: '' });
      setNotice(`${data.message} Reference: ${String(data.ticket.id).slice(-8).toUpperCase()}.`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="seller-page">
      <div className="seller-page-heading">
        <div><p className="nv-eyebrow">Help</p><h1 className="nv-page-title">Customer support</h1><p className="seller-muted">Send a message to the support team.</p></div>
      </div>
      <WhatsAppContactCard
        phoneNumber={whatsappSupportPhone}
        contextMessage="Hi, I need help with my Notes Platform account or purchase."
      />
      <section className="seller-panel seller-settings-panel">
        <div className="seller-section-heading"><h2>How can we help?</h2></div>
        <p className="seller-muted seller-support-intro">Your request is saved to your account. If support email is configured, the team is notified too.</p>
        {error && <p className="seller-alert" role="alert">{error}</p>}
        {notice && <p className="seller-success" role="status">{notice}</p>}
        <form className="seller-form" onSubmit={submit}>
          <label className="seller-form-wide">
            Subject
            <input value={form.subject} maxLength={120} onChange={(event) => setForm({ ...form, subject: event.target.value })} required />
          </label>
          <label className="seller-form-wide">
            Message
            <textarea value={form.message} maxLength={5000} rows={6} onChange={(event) => setForm({ ...form, message: event.target.value })} required />
          </label>
          <div className="seller-form-wide seller-form-actions">
            <button className="seller-button-primary" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send support request'}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
