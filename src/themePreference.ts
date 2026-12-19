export type Theme = 'dark' | 'light';

const THEME_KEY = 'omle-viewer.theme';

export function loadTheme(): Theme {
  try {
    return window.localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    // Embedded viewers may be denied access to localStorage itself.
    return 'light';
  }
}

export function saveTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // The in-memory choice still works when browser storage is unavailable.
  }
}
