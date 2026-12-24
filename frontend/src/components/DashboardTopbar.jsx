import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

export default function DashboardTopbar({
  user,
  role,
  darkMode,
  onToggleTheme,
  onLogout,
  onOpenMobileMenu,
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const searchRef = useRef(null);
  const profileRef = useRef(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const displayName = user?.displayName || user?.username || 'Learner';
  const isSeller = role === 'seller';

  useEffect(() => {
    if (searchRef.current) {
      searchRef.current.value = new URLSearchParams(location.search).get('search') || '';
    }
  }, [location.search]);

  useEffect(() => {
    function handleKeyDown(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === 'Escape') {
        setProfileOpen(false);
      }
    }
    function handleOutsideClick(event) {
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setProfileOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, []);

  function submitSearch(event) {
    event.preventDefault();
    const params = new URLSearchParams();
    const query = searchRef.current?.value || '';
    if (query.trim()) params.set('search', query.trim());
    if (!isSeller && new URLSearchParams(location.search).get('view') === 'library') {
      params.set('view', 'library');
    }
    const queryString = params.toString();
    navigate(`${isSeller ? '/seller/notes' : '/buyer/notes'}${queryString ? `?${queryString}` : ''}`);
  }

  const activityPath = isSeller ? '/seller/orders' : '/buyer/notes?view=library';
  const profilePath = isSeller ? '/seller/settings' : '/buyer/settings';

  return (
    <header className="np-topbar">
      <div className="np-topbar-left">
        {onOpenMobileMenu && (
          <button
            type="button"
            className="np-topbar-menu-btn"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
          >
            <span className="material-symbols-outlined" aria-hidden="true">menu</span>
          </button>
        )}
        <form className="np-topbar-search" role="search" onSubmit={submitSearch}>
          <span className="material-symbols-outlined np-search-icon" aria-hidden="true">search</span>
          <input
            ref={searchRef}
            type="search"
            defaultValue={new URLSearchParams(location.search).get('search') || ''}
            placeholder={isSeller ? 'Search your notes…' : 'Search notes, topics, subjects…'}
            aria-label="Search notes"
          />
          <kbd aria-hidden="true">⌘K</kbd>
        </form>
      </div>

      <div className="np-topbar-actions">
        <button
          type="button"
          className="np-icon-btn"
          onClick={onToggleTheme}
          aria-label={`Switch to ${darkMode ? 'light' : 'dark'} mode`}
          title={`Switch to ${darkMode ? 'light' : 'dark'} mode`}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            {darkMode ? 'light_mode' : 'dark_mode'}
          </span>
        </button>

        <Link
          className="np-icon-btn np-icon-btn-notify"
          to={activityPath}
          aria-label={isSeller ? 'View sales and orders' : 'View my library'}
          title={isSeller ? 'Sales and orders' : 'My library'}
        >
          <span className="material-symbols-outlined" aria-hidden="true">notifications</span>
        </Link>

        <div className="np-profile-wrap" ref={profileRef}>
          <button
            type="button"
            className={`np-profile-trigger${profileOpen ? ' is-open' : ''}`}
            onClick={() => setProfileOpen((open) => !open)}
            aria-expanded={profileOpen}
            aria-haspopup="menu"
            aria-label={`Open ${displayName} profile menu`}
          >
            <span className="np-avatar" aria-hidden="true">
              {displayName.slice(0, 1).toUpperCase()}
            </span>
            <span className="np-profile-name">{displayName}</span>
            <span className="material-symbols-outlined np-profile-chevron" aria-hidden="true">
              expand_more
            </span>
          </button>

          {profileOpen && (
            <div className="np-profile-menu" role="menu">
              <div className="np-profile-menu-head">
                <strong>{displayName}</strong>
                <span>{user?.email || (isSeller ? 'Creator account' : 'Learner account')}</span>
              </div>
              <div className="np-profile-menu-divider" />
              <Link
                to={profilePath}
                role="menuitem"
                onClick={() => setProfileOpen(false)}
              >
                <span className="material-symbols-outlined" aria-hidden="true">person</span>
                Profile &amp; settings
              </Link>
              <button
                type="button"
                role="menuitem"
                className="np-profile-signout"
                onClick={() => {
                  setProfileOpen(false);
                  onLogout();
                }}
              >
                <span className="material-symbols-outlined" aria-hidden="true">logout</span>
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
