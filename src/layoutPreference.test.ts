import { afterEach, expect, test, vi } from 'vitest';
import { defaultLayout, loadLayout, saveLayout } from './layoutPreference.ts';

afterEach(() => vi.unstubAllGlobals());

test('older layouts ignore obsolete sidebar settings, retain sizes and show panels unless explicitly hidden', () => {
  const getItem = vi.fn()
    .mockReturnValueOnce('{"sidebarWidth":320,"inspectorWidth":380,"bottomTab":"debug"}')
    .mockReturnValueOnce('{"panels":{"sidebar":"false","inspector":false}}');
  vi.stubGlobal('window', { localStorage: { getItem } });
  expect(loadLayout()).toEqual({ ...defaultLayout, inspectorWidth: 380, bottomTab: 'debug' });
  expect(loadLayout().panels).toEqual({ bottom: true, inspector: false });
});

test('unknown graph directions fall back to left-right without losing other preferences', () => {
  vi.stubGlobal('window', {
    localStorage: { getItem: () => '{"graphDirection":"invalid","bottomTab":"inference"}' },
  });
  expect(loadLayout()).toMatchObject({ graphDirection: 'LR', bottomTab: 'inference' });
});

test('graph direction round trips with panel visibility and the last visible sizes', () => {
  const store = new Map<string, string>();
  vi.stubGlobal('window', {
    localStorage: { getItem: store.get.bind(store), setItem: store.set.bind(store) },
  });
  const layout = { ...defaultLayout, panels: { bottom: false, inspector: true }, bottomHeight: 295 };
  saveLayout({ ...layout, graphDirection: 'TB' });
  expect(loadLayout()).toEqual({ ...layout, graphDirection: 'TB' });
  saveLayout(layout);
  expect(loadLayout()).toEqual(layout);
});

test('blocked storage leaves panels usable', () => {
  vi.stubGlobal('window', {
    get localStorage() { throw new Error('Storage access denied'); },
  });
  expect(loadLayout()).toEqual(defaultLayout);
  expect(() => saveLayout(defaultLayout)).not.toThrow();
});
