import { afterEach, expect, test, vi } from 'vitest';
import { loadTheme, saveTheme } from './themePreference.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

test('a missing or invalid preference defaults to light', () => {
  const getItem = vi.fn().mockReturnValueOnce(null).mockReturnValueOnce('invalid');
  vi.stubGlobal('window', { localStorage: { getItem } });
  expect(loadTheme()).toBe('light');
  expect(loadTheme()).toBe('light');
});

test('the latest theme choice is restored on the next load', () => {
  const store = new Map<string, string>();
  vi.stubGlobal('window', {
    localStorage: { getItem: store.get.bind(store), setItem: store.set.bind(store) },
  });
  saveTheme('dark');
  expect(loadTheme()).toBe('dark');
  saveTheme('light');
  expect(loadTheme()).toBe('light');
});

test('blocked storage does not prevent loading or changing the theme', () => {
  vi.stubGlobal('window', {
    get localStorage() { throw new Error('Storage access denied'); },
  });
  expect(loadTheme()).toBe('light');
  expect(() => saveTheme('dark')).not.toThrow();
});
