import { useEffect, useState } from 'react';

const THEME_STORAGE_KEY = 'notes-platform-theme';

function readInitialTheme() {
  if (typeof window === 'undefined') return false;
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    // Default to Light Mode ("Frosted Paper") per the Notes Platform design system.
    return saved !== null ? saved === 'dark' : false;
  } catch {
    return false;
  }
}

export default function useTheme() {
  const [darkMode, setDarkMode] = useState(readInitialTheme);

  useEffect(() => {
    const theme = darkMode ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage write errors in private browsing contexts.
    }
  }, [darkMode]);

  function toggleTheme() {
    setDarkMode((current) => !current);
  }

  return [darkMode, toggleTheme];
}
