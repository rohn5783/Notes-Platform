import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/useAuth';
import useTheme from '../../hooks/useTheme';
import '../SellerDashboard/SellerDashboard.css';
import './BuyerDashboard.css';

const navigation = [
  { to: '/', label: 'Dashboard', end: true, icon: '⌂' },
  { to: '/buyer/notes', label: 'Buy notes', icon: '▤' },
  { to: '/buyer/support', label: 'Customer support', icon: '?' },
  { to: '/buyer/settings', label: 'Settings', icon: '⚙' },
];

export default function BuyerLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [darkMode, toggleTheme] = useTheme();

  async function handleLogout() {
    try {
      await logout();
      navigate('/login');
    } catch {
      // Keep the buyer signed in if the server did not confirm logout.
    }
  }

  const name = user?.displayName || user?.username || 'Buyer';

  return (
    <div className={`seller-app${darkMode ? ' dark-mode' : ''} buyer-app`}>
      <aside className="seller-sidebar">
        <NavLink to="/" className="seller-brand" aria-label="Notes Platform buyer dashboard">
          <span className="seller-brand-mark" aria-hidden="true">N</span>
          <span>Notes Platform</span>
        </NavLink>
        <p className="seller-nav-label">BUYER</p>
        <nav className="seller-nav" aria-label="Buyer dashboard">
          {navigation.map(({ to, label, end, icon }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `seller-nav-link${isActive ? ' active' : ''}`}
            >
              <span className="seller-nav-icon" aria-hidden="true">{icon}</span>
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="seller-sidebar-footer">
          <span className="seller-avatar" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
          <span className="seller-account-name">
            <strong>{name}</strong>
            <small>Buyer account</small>
          </span>
        </div>
      </aside>

      <div className="seller-main-column">
        <header className="seller-topbar">
          <p>Welcome, buyer <strong>{name}</strong></p>
          <div className="seller-topbar-actions">
            <button type="button" className="seller-quiet-button" onClick={toggleTheme} aria-pressed={darkMode}>
              {darkMode ? '☀ Light mode' : '◐ Dark mode'}
            </button>
            <button type="button" className="seller-quiet-button" onClick={handleLogout}>Sign out</button>
          </div>
        </header>
        <main className="seller-content"><Outlet /></main>
      </div>
    </div>
  );
}
