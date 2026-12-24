import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/useAuth';
import useTheme from '../../hooks/useTheme';
import DashboardTopbar from '../../components/DashboardTopbar';
import './SellerDashboard.css';

const navigation = [
  { to: '/seller', label: 'Home', end: true, icon: 'home' },
  { to: '/seller/notes', label: 'My Notes & Uploads', icon: 'description' },
  { to: '/seller/orders', label: 'Sales & Orders', icon: 'receipt_long' },
  { to: '/seller/payments', label: 'Payments & Payouts', icon: 'account_balance_wallet' },
  { to: '/seller/settings', label: 'Profile & Settings', icon: 'settings' },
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
      <div
        className={`np-sidebar-backdrop${mobileMenuOpen ? ' is-open' : ''}`}
        onClick={() => setMobileMenuOpen(false)}
        aria-hidden="true"
      />

      <aside className={`seller-sidebar${mobileMenuOpen ? ' is-open' : ''}`}>
        <div className="seller-brand-wrap">
          <NavLink to="/seller" className="seller-brand" aria-label="Notes Platform seller dashboard" onClick={() => setMobileMenuOpen(false)}>
            <span className="seller-brand-mark" aria-hidden="true">
              <img className="seller-brand-logo" src="/favicon.png" alt="" />
            </span>
            <div className="seller-brand-text">
              <span className="seller-brand-title">Notes Platform</span>
              <span className="seller-brand-badge seller-brand-badge-pill">SELLER STUDIO</span>
            </div>
          </NavLink>
          <button
            type="button"
            className="seller-mobile-menu-toggle"
            aria-label="Close dashboard navigation"
            aria-controls="seller-mobile-navigation"
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen(false)}
          >
            <span className="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>

        <div id="seller-mobile-navigation" className="seller-nav-content">
          <div className="seller-nav-section">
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
            <div className="editorial-sidebar-feature-eyebrow">
              <span className="material-symbols-outlined" aria-hidden="true">auto_awesome</span>
              <span>Creator Tip</span>
            </div>
            <p>Your knowledge has value</p>
            <span>Share clear study notes and exam sheets with learners ready to study.</span>
            <NavLink to="/seller/notes" onClick={() => setMobileMenuOpen(false)}>
              Upload a new note
              <span className="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
            </NavLink>
          </section>

          <div className="seller-sidebar-footer">
            <div className="seller-avatar" aria-hidden="true">
              {displayName.slice(0, 1).toUpperCase()}
            </div>
            <div className="seller-account-name">
              <strong>{displayName}</strong>
              <small>{user?.email || 'Seller account'}</small>
            </div>
          </div>
        </div>
      </aside>

      <div className="seller-main-column">
        <DashboardTopbar
          user={user}
          role="seller"
          darkMode={darkMode}
          onToggleTheme={toggleTheme}
          onLogout={handleLogout}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        <main className="seller-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
