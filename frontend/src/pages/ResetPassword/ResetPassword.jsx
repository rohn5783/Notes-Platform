import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { resetPassword } from '../../api/auth';
import ThemeToggle from '../../components/ThemeToggle';
import useTheme from '../../hooks/useTheme';
import './ResetPassword.css';

export default function ResetPassword() {
  const [darkMode, toggleTheme] = useTheme();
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
    <div className={`auth-page${darkMode ? ' dark-mode' : ''}`}>
      <ThemeToggle darkMode={darkMode} onToggle={toggleTheme} />
      <main className="auth-card" aria-labelledby="reset-password-title">
        <div className="auth-header">
          <div className="auth-brand">
            <span className="auth-brand-mark" aria-hidden="true">
              <img className="auth-brand-logo" src="/favicon.png" alt="" />
            </span>
            <span>Notes Platform</span>
          </div>
          <h1 id="reset-password-title">Choose a new password</h1>
          <p className="auth-subtitle">Use a password between 8 and 128 characters.</p>
        </div>

        {error && (
          <div className="auth-error" role="alert">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M8 1a7 7 0 100 14A7 7 0 008 1zm-.75 3.5h1.5v5h-1.5v-5zm.75 7.5a.75.75 0 110-1.5.75.75 0 010 1.5z" />
            </svg>
            <span>{error}</span>
          </div>
        )}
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
                placeholder="Min. 8 characters"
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
                placeholder="Re-enter your new password"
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
      </main>
    </div>
  );
}
