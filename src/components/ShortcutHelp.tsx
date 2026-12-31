import React, { useLayoutEffect, useRef } from 'react';
import { shortcuts as keys, type Shortcut } from './shortcuts.ts';
import './ShortcutHelp.css';

function Group({ title, items }: { title: string; items: Shortcut[] }) {
  return (
    <section>
      <h3>{title}</h3>
      <dl>
        {items.map(({ label, key }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd><kbd>{key}</kbd></dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function ShortcutHelp({ onDismiss }: { onDismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  return (
    <dialog ref={dialog} className="shortcut-help" aria-labelledby="shortcut-heading"
      onCancel={onDismiss} onClick={e => { if (e.target === e.currentTarget) onDismiss(); }}>
      <header>
        <h2 id="shortcut-heading">{keys.help.label}</h2>
        <button className="canvas-action" {...keys.closeHelp.props} onClick={onDismiss}>✕</button>
      </header>
      <div className="shortcut-groups">
        <div>
          <Group title="Viewer" items={[keys.help, keys.openFile, keys.search, { ...keys.maximize, label: 'Maximize or restore canvas' }]} />
          <Group title="Desktop panels" items={[keys.bottom, keys.inspector]} />
          <Group title="Graph" items={[keys.fit, keys.selection, keys.clear, keys.zoomIn, keys.zoomOut, keys.actual]} />
        </div>
        <div>
          <Group title="Search" items={[keys.navigate, keys.open, keys.closeSearch]} />
          <Group title="Inference playback" items={[{ ...keys.play, label: 'Play or pause' }, keys.previous, keys.next, keys.stepOut, keys.results]} />
          <Group title="JSON editor" items={[keys.loadJson, keys.indent]} />
          <Group title="URL input" items={[keys.loadUrl, keys.cancelUrl]} />
        </div>
      </div>
    </dialog>
  );
}
