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
      <main className="auth-card register-card">
        <div className="auth-header">
          <div className="auth-brand">
            <span className="auth-brand-mark" aria-hidden="true">
              <img className="auth-brand-logo" src="/favicon.png" alt="" />
            </span>
            <span>Notes Platform</span>
          </div>
          <h1>Create your account</h1>
          <p className="auth-subtitle">Start your study journey today</p>
        </div>

        {error && (
          <div className="auth-error" role="alert">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M8 1a7 7 0 100 14A7 7 0 008 1zm-.75 3.5h1.5v5h-1.5v-5zm.75 7.5a.75.75 0 110-1.5.75.75 0 010 1.5z" />
            </svg>
            <span>{error}</span>
          </div>
        )}

        {verificationNotice && (
          <div className="auth-success" role="status">
            <p>{verificationNotice}</p>
            <p>Verify your email before signing in or using buyer and seller features.</p>
            <button
              type="button"
              className="auth-submit"
              onClick={handleResendVerification}
              disabled={submitting}
            >
              {submitting ? <span className="spinner" aria-label="Sending" /> : "Resend verification email"}
            </button>
          </div>
        )}

        {!verificationNotice && (
          <form onSubmit={handleSubmit} className="auth-form" noValidate>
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
                placeholder="you@university.edu"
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
                  <span className="material-symbols-outlined" aria-hidden="true">
                    {showPassword ? "visibility_off" : "visibility"}
                  </span>
                </button>
              </div>
            </div>

            <button type="submit" className="auth-submit" disabled={submitting}>
              {submitting ? <span className="spinner" aria-label="Creating account" /> : "Create account"}
            </button>
          </form>
        )}

        {!verificationNotice && (
          <div className="auth-divider">
            <span>OR</span>
          </div>
        )}
        {!verificationNotice && (
          <GoogleSignInButton
            onCredential={handleGoogleCredential}
            disabled={submitting}
            darkMode={darkMode}
            action="signup_with"
            clientId={googleClientId}
          />
        )}

        <p className="auth-footer">
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </main>
    </div>
  );
}
