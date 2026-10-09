import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/useAuth';
import useTheme from '../../hooks/useTheme';
import './SellerDashboard.css';

const navigation = [
  { to: '/seller', label: 'Overview', end: true, icon: '▦' },
  { to: '/seller/notes', label: 'Upload notes', icon: '↑' },
  { to: '/seller/orders', label: 'Orders', icon: '▤' },
  { to: '/seller/payments', label: 'Payments', icon: '₹' },
  { to: '/seller/settings', label: 'Settings & support', icon: '⚙' },
];

export default function SellerLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [darkMode, toggleTheme] = useTheme();

  async function handleLogout() {
    try {
      await logout();
      navigate('/login');
    } catch {
      // Keep the seller signed in when the server did not confirm logout.
    }
  }

  return (
    <div className={`seller-app${darkMode ? ' dark-mode' : ''}`}>
      <aside className="seller-sidebar">
        <NavLink to="/seller" className="seller-brand" aria-label="Notes Platform seller dashboard">
          <span className="seller-brand-mark" aria-hidden="true">N</span>
          <span>Notes Platform</span>
        </NavLink>

        <p className="seller-nav-label">SELLER</p>
        <nav className="seller-nav" aria-label="Seller dashboard">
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
          <span className="seller-avatar" aria-hidden="true">
            {(user?.displayName || user?.username || 'S').slice(0, 1).toUpperCase()}
          </span>
          <span className="seller-account-name">
            <strong>{user?.displayName || user?.username}</strong>
            <small>Seller account</small>
          </span>
        </div>
      </aside>

      <div className="seller-main-column">
        <header className="seller-topbar">
          <p>Welcome, seller <strong>{user?.displayName || user?.username}</strong></p>
          <div className="seller-topbar-actions">
            <button type="button" className="seller-quiet-button" onClick={toggleTheme}>
              {darkMode ? '☀ Light mode' : '☾ Dark mode'}
            </button>
            <button type="button" className="seller-quiet-button" onClick={handleLogout}>
              Sign out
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
