import { useState } from 'react';
import { Link } from 'react-router-dom';
import { forgotPassword } from '../../api/auth';
import ThemeToggle from '../../components/ThemeToggle';
import useTheme from '../../hooks/useTheme';
import '../ResetPassword/ResetPassword.css';

export default function ForgotPassword() {
  const [darkMode, toggleTheme] = useTheme();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError('');

    try {
      const data = await forgotPassword({ email: email.trim() });
      setSuccess(data.message);
    } catch (requestError) {
      setError(requestError.message || 'Unable to send the reset link. Try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className={`auth-page${darkMode ? ' dark-mode' : ''}`}>
      <ThemeToggle darkMode={darkMode} onToggle={toggleTheme} />
      <main className="auth-card" aria-labelledby="forgot-password-title">
        <div className="auth-header">
          <div className="auth-brand">
            <span className="auth-brand-mark" aria-hidden="true">
              <img className="auth-brand-logo" src="/favicon.png" alt="" />
            </span>
            <span>Notes Platform</span>
          </div>
          <h1 id="forgot-password-title">Forgot password?</h1>
          <p className="auth-subtitle">
            Enter your account email and we&apos;ll send you a reset link if it matches an account.
          </p>
        </div>

        {error && (
          <div className="auth-error" role="alert">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M8 1a7 7 0 100 14A7 7 0 008 1zm-.75 3.5h1.5v5h-1.5v-5zm.75 7.5a.75.75 0 110-1.5.75.75 0 010 1.5z" />
            </svg>
            <span>{error}</span>
          </div>
        )}
        {success && <div className="auth-success" role="status">{success}</div>}

        {!success && (
          <form onSubmit={handleSubmit} className="auth-form">
            <div className="form-group">
              <label htmlFor="forgot-email">Email address</label>
              <input
                id="forgot-email"
                name="email"
                type="email"
                autoComplete="email"
                maxLength={254}
                placeholder="you@university.edu"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (error) setError('');
                }}
                required
              />
            </div>
            <button type="submit" className="auth-submit" disabled={submitting}>
              {submitting ? <span className="spinner" aria-label="Sending" /> : 'Send reset link'}
            </button>
          </form>
        )}

        <p className="auth-footer">
          <Link to="/login">Back to sign in</Link>
        </p>
      </main>
    </div>
  );
}
