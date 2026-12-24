export default function ThemeToggle({ darkMode, onToggle }) {
  return (
    <button
      className={`theme-toggle${darkMode ? ' is-dark' : ''}`}
      type="button"
      role="switch"
      aria-checked={darkMode}
      aria-label={`Switch to ${darkMode ? 'light' : 'dark'} mode`}
      title={`Switch to ${darkMode ? 'light' : 'dark'} mode`}
      onClick={onToggle}
    >
      <span className="theme-toggle-knob" aria-hidden="true">
        <span className="material-symbols-outlined">
          {darkMode ? 'dark_mode' : 'light_mode'}
        </span>
      </span>
    </button>
  );
}
