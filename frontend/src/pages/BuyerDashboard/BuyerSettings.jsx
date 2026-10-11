import { useState } from 'react';
import { updateBuyerProfile } from '../../api/buyer';
import { useAuth } from '../../context/useAuth';

export default function BuyerSettings() {
  const { user, updateUser } = useAuth();
  const [profile, setProfile] = useState({
    username: user?.username || '',
    displayName: user?.displayName || user?.username || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function saveProfile(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const data = await updateBuyerProfile(profile);
      updateUser(data.user);
      setProfile({ username: data.user.username, displayName: data.user.displayName });
      setNotice('Your profile has been updated.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="seller-page">
      <div className="seller-page-heading">
        <div><p className="nv-eyebrow">Account</p><h1 className="nv-page-title">Profile settings</h1><p className="seller-muted">Update the profile details shown on your account.</p></div>
      </div>
      <section className="seller-panel seller-settings-panel">
        <div className="seller-section-heading"><h2>Buyer profile</h2></div>
        {error && <p className="seller-alert" role="alert">{error}</p>}
        {notice && <p className="seller-success" role="status">{notice}</p>}
        <form className="seller-form" onSubmit={saveProfile}>
          <label>
            Display name
            <input value={profile.displayName} maxLength={80} autoComplete="name" onChange={(event) => setProfile({ ...profile, displayName: event.target.value })} required />
          </label>
          <label>
            Username
            <input value={profile.username} maxLength={30} autoComplete="username" onChange={(event) => setProfile({ ...profile, username: event.target.value })} required />
          </label>
          <label className="seller-form-wide">
            Account email
            <input value={user?.email || ''} readOnly aria-describedby="buyer-email-note" />
          </label>
          <p className="seller-form-wide seller-field-note" id="buyer-email-note">Email changes require a verification flow and can’t be edited here.</p>
          <div className="seller-form-wide seller-form-actions">
            <button className="seller-button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
