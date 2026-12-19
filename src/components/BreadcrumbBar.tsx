import { FONT } from './typography.ts';
import React from 'react';
import { useApp } from '../App.tsx';
import { shortcuts } from './shortcuts.ts';

interface BreadcrumbBarProps {
  onOpenJsonEditor: () => void;
  onSearch: () => void;
  maximized: boolean;
  onToggleMaximize: () => void;
}

export function BreadcrumbBar({ onOpenJsonEditor, onSearch, maximized, onToggleMaximize }: BreadcrumbBarProps) {
  const { state, dispatch } = useApp();
  const { model, fileName, navHistory, navCursor } = state;

  if (!model) return null;

  const canBack    = navCursor > 0;
  const canForward = navCursor < navHistory.length - 1;

  const modelLabel = model.metadata?.name ?? fileName ?? 'Model';

  return (
    <div style={styles.root}>
      {/* Back / Forward */}
      <button
        style={{ ...styles.navBtn, opacity: canBack ? 1 : 0.3 }}
        disabled={!canBack}
        title="Back"
        onClick={() => dispatch({ type: 'NAV_BACK' })}
      >
        ←
      </button>
      <button
        style={{ ...styles.navBtn, opacity: canForward ? 1 : 0.3 }}
        disabled={!canForward}
        title="Forward"
        onClick={() => dispatch({ type: 'NAV_FORWARD' })}
      >
        →
      </button>

      <div style={styles.divider} />

      {/* Model root — always jumps to cursor 0 */}
      <button
        style={styles.seg}
        onClick={() => dispatch({ type: 'NAV_GOTO', cursor: 0 })}
        title={modelLabel}
      >
        {modelLabel}
      </button>

      {/* History segments */}
      {navHistory.slice(0, navCursor + 1).map((entry, i) => (
        <React.Fragment key={i}>
          <span style={styles.sep}>/</span>
          <button
            style={{ ...styles.seg, ...(i === navCursor ? styles.segActive : {}) }}
            onClick={() => dispatch({ type: 'NAV_GOTO', cursor: i })}
          >
            {entry.label}
          </button>
        </React.Fragment>
      ))}

      <div style={{ flex: 1 }} />
      <button className="canvas-action" {...shortcuts.search.props} onClick={onSearch}>
        <svg width="16" height="16" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.7" fill="none" aria-hidden="true">
          <circle cx="8" cy="8" r="5.5" /><path d="M12 12l5.5 5.5" />
        </svg>
      </button>
      <button className="canvas-action" {...(maximized ? shortcuts.restore : shortcuts.maximize).props} onClick={onToggleMaximize}>
        <svg width="16" height="16" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.6" fill="none" aria-hidden="true">
          <path d={maximized ? 'M3 7h4V3m6 0v4h4m0 6h-4v4m-6 0v-4H3' : 'M3 8V3h5m4 0h5v5m0 4v5h-5m-4 0H3v-5'} />
        </svg>
      </button>
      <button style={styles.jsonBtn} title="Open JSON editor" onClick={onOpenJsonEditor}>
        {'{ }'}
      </button>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    display: 'flex',
    alignItems: 'center',
    gap: 2,
    padding: '0 10px',
    height: 32,
    flexShrink: 0,
    borderBottom: '1px solid var(--t-line)',
    background: 'var(--t-bg)',
    fontFamily: '"Inter", "Segoe UI", system-ui, sans-serif',
    fontSize: FONT.body,
  },
  navBtn: {
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    color: 'var(--t-accent)',
    fontSize: 14,
    width: 24,
    height: 24,
    borderRadius: 4,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    transition: 'color 0.1s',
  },
  divider: {
    width: 1,
    height: 14,
    background: 'var(--t-frame)',
    margin: '0 4px',
    flexShrink: 0,
  },
  seg: {
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    color: 'var(--t-text4)',
    fontSize: FONT.body,
    padding: '2px 4px',
    borderRadius: 3,
    maxWidth: 160,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  segActive: {
    color: 'var(--t-text2)',
    fontWeight: 600,
    cursor: 'default',
  },
  sep: {
    color: 'var(--t-muted)',
    fontSize: FONT.small,
    userSelect: 'none',
  },
  jsonBtn: {
    flexShrink: 0, marginLeft: 4,
    background: 'none', border: '1px solid var(--t-frame)', borderRadius: 4,
    cursor: 'pointer', color: 'var(--t-text4)',
    fontFamily: 'monospace', fontSize: FONT.small, fontWeight: 600,
    padding: '1px 7px', lineHeight: '18px',
  },
};
