import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { resendVerification, verifyEmail } from '../../api/auth';
import ThemeToggle from '../../components/ThemeToggle';
import useTheme from '../../hooks/useTheme';
import '../Login/Login.css';

export default function VerifyEmail() {
  const [darkMode, toggleTheme] = useTheme();
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState('Enter your email below to request a verification link.');
  const [error, setError] = useState('');
  const [verified, setVerified] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
    if (!token) return;
    verifyEmail({ token })
      .then((result) => {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
        setStatus(result.message);
        setVerified(true);
      })
      .catch((requestError) => {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
        setStatus(requestError.message);
      });
  }, []);

  async function handleResend(event) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const result = await resendVerification({ email });
      setStatus(result.message);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className={`auth-page${darkMode ? ' dark-mode' : ''}`}>
      <ThemeToggle darkMode={darkMode} onToggle={toggleTheme} />
      <main className="auth-card">
        <div className="auth-header">
          <div className="auth-brand">
            <span className="auth-brand-mark" aria-hidden="true">
              <img className="auth-brand-logo" src="/favicon.png" alt="" />
            </span>
            <span>Notes Platform</span>
          </div>
          <h1>Verify your email</h1>
          <p className="auth-subtitle" role="status">{status}</p>
        </div>
        {error && (
          <div className="auth-error" role="alert">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M8 1a7 7 0 100 14A7 7 0 008 1zm-.75 3.5h1.5v5h-1.5v-5zm.75 7.5a.75.75 0 110-1.5.75.75 0 010 1.5z" />
            </svg>
            <span>{error}</span>
          </div>
        )}
        {verified && (
          <div className="auth-success" role="status">
            <p>Your email is verified. You can sign in now.</p>
          </div>
        )}
        {!verified && (
          <form onSubmit={handleResend} className="auth-form">
            <div className="form-group">
              <label htmlFor="verification-email">Email address</label>
              <input
                id="verification-email"
                type="email"
                autoComplete="email"
                placeholder="you@university.edu"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </div>
            <button className="auth-submit" type="submit" disabled={submitting}>
              {submitting ? <span className="spinner" aria-label="Sending" /> : 'Resend verification link'}
            </button>
          </form>
        )}
        <p className="auth-footer">
          <Link to="/login">{verified ? 'Continue to sign in' : 'Back to sign in'}</Link>
        </p>
      </main>
    </div>
  );
}
