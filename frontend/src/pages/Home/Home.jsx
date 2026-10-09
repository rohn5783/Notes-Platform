import { useState } from 'react';
import { useAuth } from '../../context/useAuth';
import { useNavigate } from 'react-router-dom';
import './Home.css';

export default function Home() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const isSeller = user?.role === 'seller';
  const [darkMode, setDarkMode] = useState(
    () => window.localStorage.getItem('notes-platform-theme') === 'dark',
  );

  function toggleTheme() {
    setDarkMode((current) => {
      const next = !current;
      window.localStorage.setItem('notes-platform-theme', next ? 'dark' : 'light');
      return next;
    });
  }

  async function handleLogout() {
    await logout();
    navigate('/login');
  }

  return (
    <div className={`home-page${darkMode ? ' dark-mode' : ''}`}>
      <header className="home-header">
        <div className="home-brand">
          <svg width="28" height="28" viewBox="0 0 32 32" fill="none">
            <rect width="32" height="32" rx="8" fill="#4f46e5" />
            <path d="M8 10h6v2H8zm0 5h10v2H8zm0 5h14v2H8z" fill="#fff" />
          </svg>
          <span>Notes Platform</span>
        </div>
        <div className="home-user">
          <span className="home-greeting">
            Welcome, {isSeller ? 'seller' : 'buyer'} <strong>{user?.username}</strong>
          </span>
          <button
            className="home-theme-toggle"
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${darkMode ? 'light' : 'dark'} mode`}
            aria-pressed={darkMode}
          >
            <span aria-hidden="true">{darkMode ? '☀' : '☾'}</span>
            {darkMode ? 'Light mode' : 'Dark mode'}
          </button>
          <button className="home-logout" onClick={handleLogout}>
            Sign out
          </button>
        </div>
      </header>

      <main className="home-main">
        {isSeller ? (
          <section className="role-dashboard seller-dashboard" aria-labelledby="dashboard-title">
            <p className="dashboard-eyebrow">Seller workspace</p>
            <h1 id="dashboard-title">Welcome, seller {user?.username}</h1>
            <p>Manage your seller account and store activity from this dashboard.</p>
            <div className="dashboard-panel">
              <h2>Seller account</h2>
              <p>Your account has seller access.</p>
            </div>
          </section>
        ) : (
          <section className="role-dashboard buyer-dashboard" aria-labelledby="dashboard-title">
            <p className="dashboard-eyebrow">Buyer dashboard</p>
            <h1 id="dashboard-title">Welcome, buyer {user?.username}</h1>
            <p>Your buyer account is ready. This is your personal Notes Platform dashboard.</p>
            <div className="dashboard-panel">
              <h2>Buyer account</h2>
              <p>Signed in as {user?.email}</p>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
