import { useLayoutEffect, useRef } from 'react';
import type { GNode, FocusMode } from './layout.ts';

export const focusLabels = {
  upstream: 'Upstream dependencies',
  downstream: 'Downstream dependencies',
  connected: 'Connected pipeline',
};

interface Props {
  node: GNode;
  x: number;
  y: number;
  breakpoint: boolean;
  onBreakpoint: () => void;
  onFocus: (mode: FocusMode) => void;
  onClose: () => void;
}

export function NodeActions({ node, x, y, breakpoint, onBreakpoint, onFocus, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    el.style.left = Math.max(4, Math.min(x, window.innerWidth - el.offsetWidth - 8)) + 'px';
    el.style.top = Math.max(4, Math.min(y, window.innerHeight - el.offsetHeight - 8)) + 'px';
    return () => el.close();
  }, [x, y]);

  return <dialog className="node-actions" aria-label="Node actions" ref={dialog}
    onCancel={onClose} onClick={e => { if (e.target === dialog.current) onClose(); }}>
    <div>
      <strong title={node.label}>{node.label}</strong>
      {node.kind === 'node' && <button onClick={onBreakpoint}>
        <span className="breakpoint-dot" />{breakpoint ? 'Remove breakpoint' : 'Add breakpoint'}
      </button>}
      {(Object.keys(focusLabels) as FocusMode[]).map(mode => (
        <button key={mode} disabled={(mode === 'upstream' && node.kind === 'input') ||
          (mode === 'downstream' && node.kind === 'output')} onClick={() => onFocus(mode)}>
          {focusLabels[mode]}
        </button>
      ))}
      <button onClick={onClose}>Cancel</button>
    </div>
  </dialog>;
}
