import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { resetPassword } from '../../api/auth';
import './ResetPassword.css';

export default function ResetPassword() {
  const [token] = useState(
    () => new URLSearchParams(window.location.hash.slice(1)).get('token') || '',
  );
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState(() =>
    token ? '' : 'This reset link is invalid or has expired.',
  );
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    // Keep the one-time token out of the address bar and browser history after capture.
    window.history.replaceState(null, '', '/reset-password');
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    if (password !== confirmPassword) {
      setError('The passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await resetPassword({ token, password });
      setSuccess(true);
    } catch (requestError) {
      setError(requestError.message || 'Unable to reset the password. Request a new link.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="reset-password-title">
        <div className="auth-header">
          <div className="auth-logo" aria-hidden="true">
            <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
              <rect width="32" height="32" rx="8" fill="#ff6b00" />
              <path d="M8 10h6v2H8zm0 5h10v2H8zm0 5h14v2H8z" fill="#fff" />
            </svg>
          </div>
          <h1 id="reset-password-title">Choose a new password</h1>
          <p className="auth-subtitle">Use a password between 8 and 128 characters.</p>
        </div>

        {error && <div className="auth-error" role="alert">{error}</div>}
        {success && (
          <div className="auth-success" role="status">
            Your password has been changed. You can now sign in with your new password.
          </div>
        )}

        {!success && token && (
          <form onSubmit={handleSubmit} className="auth-form">
            <div className="form-group">
              <label htmlFor="new-password">New password</label>
              <input
                id="new-password"
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </div>
            <div className="form-group">
              <label htmlFor="confirm-password">Confirm new password</label>
              <input
                id="confirm-password"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
              />
            </div>
            <button type="submit" className="auth-submit" disabled={submitting}>
              {submitting ? <span className="spinner" aria-label="Saving" /> : 'Save new password'}
            </button>
          </form>
        )}

        <p className="auth-footer">
          {success ? (
            <Link to="/login">Go to sign in</Link>
          ) : error.includes('invalid or has expired') ? (
            <Link to="/forgot-password">Request a new reset link</Link>
          ) : (
            <Link to="/login">Back to sign in</Link>
          )}
        </p>
      </section>
    </main>
  );
}
