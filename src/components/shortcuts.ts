function shortcut(label: string, key: string, ariaKey = key) {
  return {
    label, key,
    props: {
      title: `${label} (${key})`,
      'aria-label': label,
      'aria-keyshortcuts': ariaKey,
    },
  };
}

export type Shortcut = ReturnType<typeof shortcut>;

export function shortcutsFor(platform: string) {
  const primary = /^(Mac|iPhone|iPad|iPod)/i.test(platform) ? '⌘' : 'Ctrl+';
  return {
    search: shortcut('Search model', primary + 'K', 'Control+k Meta+k'),
    openFile: shortcut('Open model file', primary + 'O', 'Control+o Meta+o'),
    bottom: shortcut('Toggle bottom panel', 'Shift+B', 'Shift+b'),
    inspector: shortcut('Toggle inspector', 'Shift+I', 'Shift+i'),
    maximize: shortcut('Maximize canvas', 'Shift+F', 'Shift+f'),
    restore: shortcut('Restore panels', 'Shift+F', 'Shift+f'),
    zoomIn: shortcut('Zoom in', '+', 'Plus ='),
    zoomOut: shortcut('Zoom out', '−', '-'),
    fit: shortcut('Fit to view', 'F', 'f'),
    selection: shortcut('Zoom to selection', 'Z', 'z'),
    actual: shortcut('Actual size', '1'),
    clear: shortcut('Clear selection', 'Esc', 'Escape'),
    play: shortcut('Play', 'Space'),
    pause: shortcut('Pause', 'Space'),
    results: shortcut('Toggle step results when the inspector is hidden', 'R', 'r'),
    stepOut: shortcut('Step out', '↑', 'ArrowUp'),
    previous: shortcut('Previous step', '←', 'ArrowLeft'),
    next: shortcut('Next step', '→', 'ArrowRight'),
    help: shortcut('Keyboard shortcuts', '?'),
    closeHelp: shortcut('Close shortcuts', 'Esc', 'Escape'),
    navigate: shortcut('Navigate results', '↑ ↓', 'ArrowUp ArrowDown'),
    open: shortcut('Open result', 'Enter'),
    closeSearch: shortcut('Close search', 'Esc', 'Escape'),
    loadJson: shortcut('Load model', primary + 'Enter', 'Control+Enter Meta+Enter'),
    indent: shortcut('Indent JSON', 'Tab'),
    loadUrl: shortcut('Load URL', 'Enter'),
    cancelUrl: shortcut('Cancel', 'Esc', 'Escape'),
  };
}

export const shortcuts = shortcutsFor(typeof navigator === 'undefined' ? '' : navigator.platform);

export function ignoreShortcut(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.altKey) return true;
  return event.target instanceof Element && !!event.target.closest(
    'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], dialog',
  );
}
