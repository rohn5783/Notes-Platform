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
          <div className="auth-brand"><span>Notes Platform</span></div>
          <h1>Verify your email</h1>
          <p className="auth-subtitle" role="status">{status}</p>
        </div>
        {error && <div className="auth-error" role="alert">{error}</div>}
        {!verified && <form onSubmit={handleResend} className="auth-form">
          <div className="form-group">
            <label htmlFor="verification-email">Email address</label>
            <input id="verification-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </div>
          <button className="auth-submit" type="submit" disabled={submitting}>
            {submitting ? 'Sending…' : 'Resend verification link'}
          </button>
        </form>}
        {verified && <p className="auth-footer"><Link to="/login">Continue to sign in</Link></p>}
        {!verified && <p className="auth-footer"><Link to="/login">Back to sign in</Link></p>}
      </main>
    </div>
  );
}
