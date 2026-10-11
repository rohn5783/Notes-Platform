import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/useAuth';
import useTheme from '../../hooks/useTheme';
import './SellerDashboard.css';

const navigation = [
  { to: '/seller', label: 'Creator Dashboard', end: true, icon: 'analytics' },
  { to: '/seller/notes', label: 'Upload & Sell Notes', icon: 'cloud_upload' },
  { to: '/seller/orders', label: 'Sales & Orders', icon: 'shopping_cart' },
  { to: '/seller/payments', label: 'Payments & Payouts', icon: 'payments' },
  { to: '/seller/settings', label: 'Settings & Support', icon: 'settings' },
];

export default function SellerLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [darkMode, toggleTheme] = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => setMobileMenuOpen(false), [pathname]);

  async function handleLogout() {
    try {
      await logout();
      navigate('/login');
    } catch {
      // Keep the seller signed in when the server did not confirm logout.
    }
  }

  const displayName = user?.displayName || user?.username || user?.email || 'Seller';

  return (
    <div className={`seller-app${darkMode ? ' dark-mode' : ' light-mode'}`}>
      <aside className="seller-sidebar">
        <div className="seller-brand-wrap">
          <NavLink to="/seller" className="seller-brand" aria-label="Notes Platform seller dashboard">
            <span className="seller-brand-mark" aria-hidden="true">
              <span className="material-symbols-outlined" style={{ fontSize: 20 }}>auto_stories</span>
            </span>
            <div className="seller-brand-text">
              <span className="seller-brand-title">Notes Platform</span>
              <span className="seller-brand-badge">SELLER STUDIO</span>
            </div>
          </NavLink>
          <button
            type="button"
            className="seller-mobile-menu-toggle"
            aria-label={mobileMenuOpen ? 'Close dashboard navigation' : 'Open dashboard navigation'}
            aria-controls="seller-mobile-navigation"
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((open) => !open)}
          >
            <span className="material-symbols-outlined" aria-hidden="true">{mobileMenuOpen ? 'close' : 'menu'}</span>
          </button>
        </div>

        <div id="seller-mobile-navigation" className={`seller-nav-content${mobileMenuOpen ? ' open' : ''}`}>
          <div className="seller-nav-section">
            <p className="seller-nav-label">CREATOR STUDIO</p>
            <nav className="seller-nav" aria-label="Seller navigation">
              {navigation.map(({ to, label, end, icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) => `seller-nav-link${isActive ? ' active' : ''}`}
                >
                  <span className="material-symbols-outlined seller-nav-icon" aria-hidden="true">{icon}</span>
                  <span className="seller-nav-text">{label}</span>
                </NavLink>
              ))}
            </nav>
          </div>

          <div className="seller-nav-section">
            <p className="seller-nav-label">EXPLORE</p>
            <nav className="seller-nav">
              <NavLink to="/" className="seller-nav-link" onClick={() => setMobileMenuOpen(false)}>
                <span className="material-symbols-outlined seller-nav-icon" aria-hidden="true">explore</span>
                <span className="seller-nav-text">Discover Library</span>
              </NavLink>
            </nav>
          </div>
        </div>

        <div className="seller-sidebar-footer">
          <div className="seller-avatar" aria-hidden="true">
            {displayName.slice(0, 1).toUpperCase()}
          </div>
          <div className="seller-account-name">
            <strong>{displayName}</strong>
            <small>{user?.email || 'Seller account'}</small>
          </div>
        </div>
      </aside>

      <div className="seller-main-column">
        <header className="seller-topbar">
          <div className="seller-topbar-context">
            <span className="seller-topbar-greeting">Seller workspace</span>
            <strong>{displayName}</strong>
          </div>

          <div className="seller-topbar-actions">
            <button
              type="button"
              className="seller-quiet-button"
              onClick={toggleTheme}
              aria-label={`Switch to ${darkMode ? 'light' : 'dark'} mode`}
            >
              <span className="material-symbols-outlined">
                {darkMode ? 'light_mode' : 'dark_mode'}
              </span>
              <span>{darkMode ? 'Light' : 'Dark'}</span>
            </button>
            <button
              type="button"
              className="seller-quiet-button seller-logout-btn"
              onClick={handleLogout}
              title="Sign out"
            >
              <span className="material-symbols-outlined">logout</span>
              <span>Sign out</span>
            </button>
          </div>
        </header>

        <main className="seller-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
