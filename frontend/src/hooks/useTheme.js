import { useState } from 'react';

export default function useTheme() {
  const [darkMode, setDarkMode] = useState(
    () => window.localStorage.getItem('notes-platform-theme') === 'dark',
  );

  function toggleTheme() {
    setDarkMode((current) => {
      const next = !current;
      window.localStorage.setItem('notes-platform-theme', next ? 'dark' : 'light');
      return next;
    });
  }

  return [darkMode, toggleTheme];
}
