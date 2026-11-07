import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

export default function DashboardTopbar({
  user,
  role,
  darkMode,
  onToggleTheme,
  onLogout,
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const searchRef = useRef(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const displayName = user?.displayName || user?.username || 'Learner';
  const isSeller = role === 'seller';

  useEffect(() => {
    if (searchRef.current) {
      searchRef.current.value = new URLSearchParams(location.search).get('search') || '';
    }
  }, [location.search]);

  useEffect(() => {
    function focusSearch(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    }
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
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
    <header className="seller-topbar editorial-topbar">
      <form className="seller-topbar-search editorial-search" role="search" onSubmit={submitSearch}>
        <span className="material-symbols-outlined seller-search-icon" aria-hidden="true">search</span>
        <input
          ref={searchRef}
          type="search"
          defaultValue={new URLSearchParams(location.search).get('search') || ''}
          placeholder={isSeller ? 'Search your notes…' : 'Search notes, topics, subjects…'}
          aria-label="Search notes"
        />
        <kbd aria-hidden="true"><span>⌘</span> K</kbd>
      </form>

      <div className="seller-topbar-actions editorial-topbar-actions">
        <button
          type="button"
          className="seller-quiet-button editorial-theme-toggle"
          onClick={onToggleTheme}
          aria-label={`Switch to ${darkMode ? 'light' : 'dark'} mode`}
          title={`Switch to ${darkMode ? 'light' : 'dark'} mode`}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            {darkMode ? 'light_mode' : 'dark_mode'}
          </span>
        </button>
        <Link
          className="editorial-icon-link"
          to={activityPath}
          aria-label={isSeller ? 'View sales and orders' : 'View my library'}
          title={isSeller ? 'Sales and orders' : 'My library'}
        >
          <span className="material-symbols-outlined" aria-hidden="true">notifications_none</span>
        </Link>
        <details
          className="editorial-profile"
          open={profileOpen}
          onToggle={(event) => setProfileOpen(event.currentTarget.open)}
        >
          <summary aria-label={`Open ${displayName} profile menu`}>
            <span className="editorial-avatar" aria-hidden="true">{displayName.slice(0, 1).toUpperCase()}</span>
            <span className="editorial-profile-name">{displayName}</span>
            <span className="material-symbols-outlined editorial-profile-chevron" aria-hidden="true">expand_more</span>
          </summary>
          <div className="editorial-profile-menu">
            <span className="editorial-profile-email">{user?.email || (isSeller ? 'Creator account' : 'Learner account')}</span>
            <Link to={profilePath} onClick={() => setProfileOpen(false)}>
              <span className="material-symbols-outlined" aria-hidden="true">person</span>
              Profile &amp; settings
            </Link>
            <button type="button" onClick={onLogout}>
              <span className="material-symbols-outlined" aria-hidden="true">logout</span>
              Sign out
            </button>
          </div>
        </details>
      </div>
    </header>
  );
}
