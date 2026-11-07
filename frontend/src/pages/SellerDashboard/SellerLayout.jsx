import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/useAuth';
import useTheme from '../../hooks/useTheme';
import DashboardTopbar from '../../components/DashboardTopbar';
import './SellerDashboard.css';

const navigation = [
  { to: '/seller', label: 'Home', end: true, icon: 'home' },
  { to: '/seller/notes', label: 'My Notes & Uploads', icon: 'cloud_upload' },
  { to: '/seller/orders', label: 'Sales & Orders', icon: 'shopping_cart' },
  { to: '/seller/payments', label: 'Payments & Payouts', icon: 'payments' },
  { to: '/seller/settings', label: 'Profile & Settings', icon: 'person' },
];

export default function SellerLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [darkMode, toggleTheme] = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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
              <img
                className="seller-brand-logo"
                src="/Notes%20Platform_%20Sleek%20Purple%20Notebook%20Logo.png"
                alt=""
              />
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

          <section className="editorial-sidebar-feature" aria-label="Creator tools">
            <span className="material-symbols-outlined" aria-hidden="true">workspace_premium</span>
            <p>Your knowledge has value</p>
            <span>Share your expertise with a community ready to learn.</span>
            <NavLink to="/seller/notes" onClick={() => setMobileMenuOpen(false)}>
              Upload notes <span className="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
            </NavLink>
          </section>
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
        <DashboardTopbar user={user} role="seller" darkMode={darkMode} onToggleTheme={toggleTheme} onLogout={handleLogout} />

        <main className="seller-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
