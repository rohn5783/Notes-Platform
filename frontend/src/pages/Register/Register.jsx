import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/useAuth";
import ThemeToggle from "../../components/ThemeToggle";
import GoogleSignInButton from "../../components/GoogleSignInButton";
import { resendVerification } from "../../api/auth";
import useTheme from "../../hooks/useTheme";
import "./Register.css";

export default function Register({ googleClientId }) {
  const { register, loginWithGoogle } = useAuth();
  const navigate = useNavigate();
  const [darkMode, toggleTheme] = useTheme();

  const [form, setForm] = useState({
    username: "",
    email: "",
    password: "",
  });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [verificationEmail, setVerificationEmail] = useState("");
  const [verificationNotice, setVerificationNotice] = useState("");

  function handleChange(e) {
    setForm((current) => ({ ...current, [e.target.name]: e.target.value }));
    if (error) setError("");
  }

  async function handleGoogleCredential(credential) {
    setSubmitting(true);
    setError("");
    try {
      const data = await loginWithGoogle(credential);
      navigate(data.user.role === "seller" ? "/seller" : "/");
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const result = await register(form);
      setVerificationEmail(form.email.trim());
      setVerificationNotice(result.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResendVerification() {
    setSubmitting(true);
    setError("");
    try {
      const result = await resendVerification({ email: verificationEmail });
      setVerificationNotice(result.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className={`auth-page register-page${darkMode ? " dark-mode" : ""}`}>
      <ThemeToggle darkMode={darkMode} onToggle={toggleTheme} />
      <div className="auth-card register-card">
        <div className="auth-header">
          <div className="auth-brand">
            <span className="auth-brand-mark" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14" />
              </svg>
            </span>
            <span>Notes Platform</span>
          </div>
          <h1>
            Create Your Account <span aria-hidden="true">🚀</span>
          </h1>
          <p className="auth-subtitle">Start your study journey today</p>
        </div>

        {error && (
          <div className="auth-error" role="alert">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
              <path d="M8 1a7 7 0 100 14A7 7 0 008 1zm-.75 3.5h1.5v5h-1.5v-5zm.75 7.5a.75.75 0 110-1.5.75.75 0 010 1.5z" />
            </svg>
            {error}
          </div>
        )}

        {verificationNotice && (
          <div className="auth-success" role="status">
            <p>{verificationNotice}</p>
            <p>Verify your email before signing in or using buyer and seller features.</p>
            <button type="button" className="auth-submit" onClick={handleResendVerification} disabled={submitting}>
              Resend verification email
            </button>
          </div>
        )}

        {!verificationNotice && <form onSubmit={handleSubmit} className="auth-form" noValidate>
          <div className="form-group">
            <label htmlFor="register-username">Username</label>
            <input
              id="register-username"
              name="username"
              type="text"
              autoComplete="username"
              placeholder="Choose a username"
              value={form.username}
              onChange={handleChange}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="register-email">Email</label>
            <input
              id="register-email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="name@example.com"
              value={form.email}
              onChange={handleChange}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="register-password">Password</label>
            <div className="password-wrapper">
              <input
                id="register-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Min. 8 characters"
                value={form.password}
                onChange={handleChange}
                required
                minLength={8}
              />
              <button
                type="button"
                className="toggle-password"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? (
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24" />
                    <line x1="1" y1="1" x2="23" y2="23" />
                  </svg>
                ) : (
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </div>
          </div>

          <button type="submit" className="auth-submit" disabled={submitting}>
            {submitting ? <span className="spinner" /> : "Create account"}
          </button>
        </form>}

        {!verificationNotice && <div className="auth-divider">
          <span>OR</span>
        </div>}
        {!verificationNotice && <GoogleSignInButton
          onCredential={handleGoogleCredential}
          disabled={submitting}
          darkMode={darkMode}
          action="signup_with"
          clientId={googleClientId}
        />}

        <p className="auth-footer">
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
