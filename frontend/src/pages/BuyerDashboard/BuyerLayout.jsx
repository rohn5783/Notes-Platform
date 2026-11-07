import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/useAuth';
import useTheme from '../../hooks/useTheme';
import DashboardTopbar from '../../components/DashboardTopbar';
import '../SellerDashboard/SellerDashboard.css';
import './BuyerDashboard.css';

const navigation = [
  { to: '/', label: 'Home', end: true, icon: 'home' },
  { to: '/buyer/notes', label: 'Marketplace', icon: 'auto_stories', excludeLibrary: true },
  { to: '/buyer/notes?view=library', label: 'My Library', icon: 'bookmark' },
  { to: '/buyer/purchases', label: 'Payment & Purchase History', icon: 'receipt_long' },
  { to: '/buyer/settings', label: 'Profile & Settings', icon: 'person' },
  { to: '/buyer/support', label: 'Help & Support', icon: 'support_agent' },
];

export default function BuyerLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [darkMode, toggleTheme] = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  async function handleLogout() {
    try {
      await logout();
      navigate('/login');
    } catch {
      // Keep the buyer signed in if the server did not confirm logout.
    }
  }

  const name = user?.displayName || user?.username || 'Scholar';
  const isSeller = user?.role === 'seller';

  return (
    <div className={`seller-app${darkMode ? ' dark-mode' : ' light-mode'} buyer-app`}>
      <aside className="seller-sidebar">
        <div className="seller-brand-wrap">
          <NavLink to="/" className="seller-brand" aria-label="Notes Platform">
            <span className="seller-brand-mark" aria-hidden="true">
              <img
                className="seller-brand-logo"
                src="/Notes%20Platform_%20Sleek%20Purple%20Notebook%20Logo.png"
                alt=""
              />
            </span>
            <div className="seller-brand-text">
              <span className="seller-brand-title">Notes Platform</span>
              <span className="seller-brand-badge">STUDY SPACE</span>
            </div>
          </NavLink>
          <button
            type="button"
            className="seller-mobile-menu-toggle"
            aria-label={mobileMenuOpen ? 'Close dashboard navigation' : 'Open dashboard navigation'}
            aria-controls="buyer-mobile-navigation"
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((open) => !open)}
          >
            <span className="material-symbols-outlined" aria-hidden="true">{mobileMenuOpen ? 'close' : 'menu'}</span>
          </button>
        </div>

        <div id="buyer-mobile-navigation" className={`seller-nav-content${mobileMenuOpen ? ' open' : ''}`}>
          <div className="seller-nav-section">
            <p className="seller-nav-label">YOUR LEARNING SPACE</p>
            <nav className="seller-nav" aria-label="Scholar navigation">
              {navigation.map(({ to, label, end, icon, excludeLibrary }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) => {
                    const libraryIsActive = location.pathname === '/buyer/notes'
                      && new URLSearchParams(location.search).get('view') === 'library';
                    const active = to.includes('view=library')
                      ? libraryIsActive
                      : isActive && !(excludeLibrary && libraryIsActive);
                    return `seller-nav-link${active ? ' active' : ''}`;
                  }}
                >
                  <span className="material-symbols-outlined seller-nav-icon" aria-hidden="true">{icon}</span>
                  <span className="seller-nav-text">{label}</span>
                </NavLink>
              ))}
            </nav>
          </div>

          {isSeller && (
            <div className="seller-nav-section">
              <p className="seller-nav-label">SELLER PORTAL</p>
              <nav className="seller-nav">
                <NavLink to="/seller" className="seller-nav-link" onClick={() => setMobileMenuOpen(false)}>
                  <span className="material-symbols-outlined seller-nav-icon" aria-hidden="true">analytics</span>
                  <span className="seller-nav-text">Creator Studio</span>
                </NavLink>
              </nav>
            </div>
          )}
        </div>

        <section className="editorial-sidebar-feature" aria-label="Discover learning materials">
          <span className="material-symbols-outlined" aria-hidden="true">workspace_premium</span>
          <p>Build a richer library</p>
          <span>Quality study notes, made by learners who know the journey.</span>
          <NavLink to="/buyer/notes" onClick={() => setMobileMenuOpen(false)}>
            Explore notes <span className="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
          </NavLink>
        </section>

        <div className="seller-sidebar-footer">
          <div className="seller-avatar" aria-hidden="true">
            {name.slice(0, 1).toUpperCase()}
          </div>
          <div className="seller-account-name">
            <strong>{name}</strong>
            <small>{user?.email || 'Buyer account'}</small>
          </div>
        </div>
      </aside>

      <div className="seller-main-column">
        <DashboardTopbar user={user} role="buyer" darkMode={darkMode} onToggleTheme={toggleTheme} onLogout={handleLogout} />

        <main className="seller-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
