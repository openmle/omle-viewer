import type { Panel } from '../layoutPreference.ts';
import { FONT } from './typography.ts';
import React from 'react';
import { useApp } from '../App.tsx';
import { shortcuts } from './shortcuts.ts';
import './BreadcrumbBar.css';

interface BreadcrumbBarProps {
  showFileActions: boolean;
  onOpenJsonEditor: () => void;
  onSearch: () => void;
  maximized: boolean;
  onToggleMaximize: () => void;
  onTogglePanel?: (panel: Panel) => void;
}

const panelIcons = [
  { panel: 'sidebar', label: 'left outline', divider: 'M6.5 3v12', fill: 'M2 3h4.5v12H2z' },
  { panel: 'bottom', label: 'bottom panel', divider: 'M2 10.5h14', fill: 'M2 10.5h14V15H2z' },
  { panel: 'inspector', label: 'right inspector', divider: 'M11.5 3v12', fill: 'M11.5 3H16v12h-4.5z' },
] as const;

export function BreadcrumbBar({ showFileActions, onOpenJsonEditor, onSearch, maximized, onToggleMaximize, onTogglePanel }: BreadcrumbBarProps) {
  const { state, dispatch, openFilePicker } = useApp();
  const { model, fileName, navHistory, navCursor } = state;

  if (!model) return null;

  const canBack    = navCursor > 0;
  const canForward = navCursor < navHistory.length - 1;

  const modelLabel = model.metadata?.name ?? fileName ?? 'Model';

  return (
    <div className={onTogglePanel ? 'breadcrumb-with-panels' : undefined} style={styles.root}>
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

      <nav aria-label="Model path" className="breadcrumb-path">
        {showFileActions && (
          <button className="canvas-action" aria-label="Open model file" title="Open model file…" onClick={openFilePicker}>
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor"
              strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 15V5a1 1 0 0 1 1-1h4l2 2h7a1 1 0 0 1 1 1v2M2 16l2-7h15l-2 7Z" />
            </svg>
          </button>
        )}
        {/* Model root — always jumps to cursor 0 */}
        <button
          style={styles.seg}
          onClick={() => dispatch({ type: 'NAV_GOTO', cursor: 0 })}
          title={modelLabel}
        >
          {modelLabel}
        </button>

        {showFileActions && (
          <button className="canvas-action" aria-label="Close model" title="Close model"
            onClick={() => dispatch({ type: 'CLEAR_MODEL' })}>
            <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.6"
              strokeLinecap="round" aria-hidden="true">
              <path d="M4 4l8 8m0-8-8 8" />
            </svg>
          </button>
        )}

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
      </nav>
      <button className="canvas-action breadcrumb-search" {...shortcuts.search.props} onClick={onSearch}>
        <svg width="16" height="16" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.7" fill="none" aria-hidden="true">
          <circle cx="8" cy="8" r="5.5" /><path d="M12 12l5.5 5.5" />
        </svg>
      </button>
      {onTogglePanel && <div style={styles.panels} role="group" aria-label="Panel visibility">
        {panelIcons.map(({ panel, label, divider, fill }) => {
          const visible = state.panels[panel];
          return <button key={panel} className="canvas-action" {...shortcuts[panel].props}
            title={`${visible ? 'Hide' : 'Show'} ${label} (${shortcuts[panel].key})`}
            aria-expanded={visible} onClick={() => onTogglePanel(panel)}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" strokeWidth="1.5" aria-hidden="true">
              {visible && <path d={fill} fill="var(--t-accent)" />}
              <rect x="1.5" y="2.5" width="15" height="13" rx="2" stroke="currentColor" />
              <path d={divider} stroke={visible ? 'var(--t-accent)' : 'currentColor'} />
            </svg>
          </button>;
        })}
      </div>}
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
    minHeight: 32,
    flexShrink: 0,
    borderBottom: '1px solid var(--t-line)',
    background: 'var(--t-bg)',
    fontFamily: '"Inter", "Segoe UI", system-ui, sans-serif',
    fontSize: FONT.body,
  },
  panels: {
    display: 'flex', alignItems: 'center', flexShrink: 0, borderRadius: 6, background: 'var(--t-surface)',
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
