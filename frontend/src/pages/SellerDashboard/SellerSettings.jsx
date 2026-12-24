import { useState } from 'react';
import { useAuth } from '../../context/useAuth';
import { sendSupportRequest, updateSellerProfile } from '../../api/seller';
import WhatsAppContactCard from '../../components/WhatsAppContactCard';

export default function SellerSettings({ whatsappSupportPhone = '' }) {
  const { user, updateUser } = useAuth();
  const [profile, setProfile] = useState(() => ({
    username: user?.username || '',
    displayName: user?.displayName || user?.username || '',
  }));
  const [support, setSupport] = useState({ subject: '', message: '' });
  const [profileBusy, setProfileBusy] = useState(false);
  const [supportBusy, setSupportBusy] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [supportError, setSupportError] = useState('');
  const [profileNotice, setProfileNotice] = useState('');
  const [supportNotice, setSupportNotice] = useState('');

  async function saveProfile(event) {
    event.preventDefault();
    setProfileBusy(true);
    setProfileError('');
    setProfileNotice('');
    try {
      const data = await updateSellerProfile(profile);
      updateUser(data.user);
      setProfile({ username: data.user.username, displayName: data.user.displayName });
      setProfileNotice('Profile updated.');
    } catch (requestError) {
      setProfileError(requestError.message);
    } finally {
      setProfileBusy(false);
    }
  }

  async function submitSupport(event) {
    event.preventDefault();
    setSupportBusy(true);
    setSupportError('');
    setSupportNotice('');
    try {
      const data = await sendSupportRequest(support);
      setSupport({ subject: '', message: '' });
      setSupportNotice(`${data.message} Reference: ${String(data.ticket.id).slice(-8).toUpperCase()}.`);
    } catch (requestError) {
      setSupportError(requestError.message);
    } finally {
      setSupportBusy(false);
    }
  }

  return (
    <div className="seller-page">
      <div className="seller-page-heading">
        <div><p className="nv-eyebrow">Account</p><h1 className="nv-page-title">Settings &amp; support</h1><p className="seller-muted">Manage your profile and contact customer support.</p></div>
      </div>

      <section className="seller-panel seller-settings-panel">
        <div className="seller-section-heading"><h2>Seller profile</h2></div>
        {profileError && <p className="seller-alert" role="alert">{profileError}</p>}
        {profileNotice && <p className="seller-success" role="status">{profileNotice}</p>}
        <form className="seller-form" onSubmit={saveProfile}>
          <label>
            Display name
            <input value={profile.displayName} maxLength={80} onChange={(event) => setProfile({ ...profile, displayName: event.target.value })} required />
          </label>
          <label>
            Username
            <input value={profile.username} maxLength={30} autoComplete="username" onChange={(event) => setProfile({ ...profile, username: event.target.value })} required />
          </label>
          <label className="seller-form-wide">
            Account email
            <input value={user?.email || ''} readOnly aria-describedby="email-readonly-note" />
          </label>
          <p className="seller-form-wide seller-field-note" id="email-readonly-note">
            Email changes require a verification flow and can’t be edited here.
          </p>
          <div className="seller-form-wide seller-form-actions">
            <button className="seller-button-primary" type="submit" disabled={profileBusy}>
              {profileBusy ? 'Saving…' : 'Save profile'}
            </button>
          </div>
        </form>
      </section>

      <section className="seller-panel seller-settings-panel">
        <div className="seller-section-heading"><h2>Customer service</h2></div>
        <p className="seller-muted seller-support-intro">
          Send a message to the support team. Your request is saved with your seller account.
        </p>
        <WhatsAppContactCard
          phoneNumber={whatsappSupportPhone}
          contextMessage="Hi, I need seller support for Notes Platform."
          description="Need faster help with note uploads, orders, or payments? Message us on WhatsApp."
        />
        {supportError && <p className="seller-alert" role="alert">{supportError}</p>}
        {supportNotice && <p className="seller-success" role="status">{supportNotice}</p>}
        <form className="seller-form" onSubmit={submitSupport}>
          <label className="seller-form-wide">
            Subject
            <input value={support.subject} maxLength={120} onChange={(event) => setSupport({ ...support, subject: event.target.value })} required />
          </label>
          <label className="seller-form-wide">
            How can we help?
            <textarea value={support.message} maxLength={5000} rows={6} onChange={(event) => setSupport({ ...support, message: event.target.value })} required />
          </label>
          <div className="seller-form-wide seller-form-actions">
            <button className="seller-button-primary" type="submit" disabled={supportBusy}>
              {supportBusy ? 'Sending…' : 'Send support request'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
