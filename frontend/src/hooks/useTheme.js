import { useState } from 'react';

export default function useTheme() {
  const [darkMode, setDarkMode] = useState(() => {
    const saved = window.localStorage.getItem('notes-platform-theme');
    return saved !== null ? saved === 'dark' : true;
  });

  function toggleTheme() {
    setDarkMode((current) => {
      const next = !current;
      window.localStorage.setItem('notes-platform-theme', next ? 'dark' : 'light');
      return next;
    });
  }

  return [darkMode, toggleTheme];
}
