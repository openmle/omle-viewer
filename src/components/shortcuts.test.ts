import { expect, test } from 'vitest';
import { shortcutsFor } from './shortcuts.ts';

test.each([
  ['MacIntel', '⌘'],
  ['iPad', '⌘'],
  ['Win32', 'Ctrl+'],
  ['Linux x86_64', 'Ctrl+'],
  ['', 'Ctrl+'],
])('uses the platform modifier for opening, searching and JSON loading on %s', (platform, modifier) => {
  const keys = shortcutsFor(platform);
  expect(keys.openFile.props.title).toBe(`Open model file (${modifier}O)`);
  expect(keys.search.props.title).toBe(`Search model (${modifier}K)`);
  expect(keys.loadJson.props.title).toBe(`Load model (${modifier}Enter)`);
});

test('shortcut hints preserve accessible command names and keyboard equivalents', () => {
  const keys = shortcutsFor('MacIntel');
  expect(keys.previous.props).toEqual({
    title: 'Previous step (←)',
    'aria-label': 'Previous step',
    'aria-keyshortcuts': 'ArrowLeft',
  });
  expect(keys.next.props.title).toBe('Next step (→)');
  expect(keys.zoomIn.props.title).toBe('Zoom in (+)');
  expect(keys.zoomOut.props.title).toBe('Zoom out (−)');
  expect(keys.fit.props.title).toBe('Fit to view (F)');
  expect(keys.play.key).toBe(keys.pause.key);
  expect(keys.maximize.key).toBe(keys.restore.key);
});
