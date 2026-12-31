import type { Panel } from '../layoutPreference.ts';
import { FONT } from './typography.ts';
import React from 'react';
import { useApp } from '../App.tsx';
import { shortcuts } from './shortcuts.ts';
import { useTheme } from '../ThemeContext.tsx';
import { OMLEIconHtml } from './shared/OMLEIcon.tsx';
import './BreadcrumbBar.css';

declare const __APP_VERSION__: string;

interface BreadcrumbBarProps {
  onSearch: () => void;
  maximized: boolean;
  onToggleMaximize: () => void;
  onTogglePanel?: (panel: Panel) => void;
}

const panelIcons = [
  { panel: 'bottom', label: 'bottom panel', divider: 'M2 10.5h14', fill: 'M2 10.5h14V15H2z' },
  { panel: 'inspector', label: 'right inspector', divider: 'M11.5 3v12', fill: 'M11.5 3H16v12h-4.5z' },
] as const;

export function BreadcrumbBar({ onSearch, maximized, onToggleMaximize, onTogglePanel }: BreadcrumbBarProps) {
  const { state, dispatch, openFilePicker } = useApp();
  const { model, fileName, navHistory, navCursor } = state;

  const { theme, toggleTheme } = useTheme();
  const showTools = !!model && !state.showJsonEditor;

  const canBack    = navCursor > 0;
  const canForward = navCursor < navHistory.length - 1;

  const modelLabel = fileName === 'notebook-model' ? model?.metadata?.name || fileName : fileName ?? 'Model';

  return (
    <div className="viewer-toolbar" data-tools={showTools || undefined} style={styles.root}>
      <span className="viewer-brand" title={`OMLE Viewer v${__APP_VERSION__}`}>
        <OMLEIconHtml size={19} /> OMLE Viewer <small>v{__APP_VERSION__}</small>
      </span>
      {showTools && <>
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
      </>}
      <nav aria-label="Model path" className="breadcrumb-path">
        <button className="canvas-action" {...shortcuts.openFile.props} onClick={openFilePicker}>
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor"
            strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
            <path d="M2 15V5a1 1 0 0 1 1-1h4l2 2h7a1 1 0 0 1 1 1v2M2 16l2-7h15l-2 7Z" />
          </svg>
        </button>
        {model && <>
          <button
            className="breadcrumb-file"
            style={styles.seg}
            onClick={() => dispatch({ type: 'NAV_GOTO', cursor: 0 })}
            title={modelLabel}
          >
            {modelLabel}
          </button>

          <button className="canvas-action" aria-label="Close model" title="Close model"
            onClick={() => dispatch({ type: 'CLEAR_MODEL' })}>
            <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.6"
              strokeLinecap="round" aria-hidden="true">
              <path d="M4 4l8 8m0-8-8 8" />
            </svg>
          </button>
        </>}
        {showTools && navHistory.slice(0, navCursor + 1).map((entry, i) => (
          <React.Fragment key={i}>
            <span style={styles.sep}>/</span>
            <button
              title={entry.label}
              style={{ ...styles.seg, ...(i === navCursor ? styles.segActive : {}) }}
              onClick={() => dispatch({ type: 'NAV_GOTO', cursor: i })}
            >
              {entry.label}
            </button>
          </React.Fragment>
        ))}
      </nav>
      {showTools && <>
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
      </>}
      <button className="canvas-action" title="Toggle theme" aria-label="Toggle theme" onClick={toggleTheme}>
        {theme === 'dark' ? '☀' : '☾'}
      </button>
      <a className="canvas-action" href="https://github.com/openmle/omle" target="_blank" rel="noopener noreferrer"
        title="OMLE on GitHub" aria-label="OMLE on GitHub (opens in a new tab)">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
        </svg>
      </a>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    display: 'flex',
    alignItems: 'center',
    gap: 2,
    padding: '0 10px',
    minHeight: 38,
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
    maxWidth: 240,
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
};
