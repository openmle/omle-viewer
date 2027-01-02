import { FONT } from '../typography.ts';
import React, { useState } from 'react';
import './IconButton.css';

// ── Public component ──────────────────────────────────────────────────────────

export function JsonView({ value, inline = false, defaultDepth = 2, action }: {
  value: unknown;
  inline?: boolean;
  defaultDepth?: number;
  action?: React.ReactNode;
}) {
  const [expandDepth, setExpandDepth] = useState(defaultDepth);
  const [treeKey, setTreeKey] = useState(0);
  const isExpanded = expandDepth === Infinity;

  const toggleLabel = isExpanded ? 'Collapse to default depth' : 'Expand all nodes';

  return (
    <div style={inline ? s.rootInline : s.root}>
      <div style={inline ? s.inlineActions : s.actions}>
        {action}
        <button
          type="button"
          className="icon-button"
          aria-label={toggleLabel}
          onClick={() => {
            const next = isExpanded ? defaultDepth : Infinity;
            setExpandDepth(next);
            setTreeKey(k => k + 1);
          }}
          title={toggleLabel}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <rect x="1.5" y="1.5" width="13" height="13" rx="1.5" />
            <path d="M5 8h6" />
            {!isExpanded && <path d="M8 5v6" />}
          </svg>
        </button>
      </div>
      <div key={treeKey}>
        <JsonNode value={value} depth={0} defaultOpenDepth={expandDepth} />
      </div>
    </div>
  );
}

// ── Tree node ─────────────────────────────────────────────────────────────────

function JsonNode({ value, depth, defaultOpenDepth }: { value: unknown; depth: number; defaultOpenDepth: number }) {
  const [open, setOpen] = useState(depth < defaultOpenDepth);

  // Primitives
  if (value === null) return <span style={s.null}>null</span>;
  if (typeof value === 'boolean') return <span style={s.bool}>{String(value)}</span>;
  if (typeof value === 'number') return <span style={s.num}>{value}</span>;
  if (typeof value === 'string') return <span style={s.str}>"{value}"</span>;
  if (typeof value !== 'object') return <span style={s.str}>{String(value)}</span>;

  const isArray = Array.isArray(value);
  const fields = isArray ? undefined : Object.entries(value);
  const count = isArray ? value.length : fields!.length;

  const ob = isArray ? '[' : '{';
  const cb = isArray ? ']' : '}';
  const summary = `${count} ${isArray ? (count === 1 ? 'item' : 'items') : (count === 1 ? 'key' : 'keys')}`;

  if (count === 0) {
    return <span style={s.bracket}>{ob}{cb}</span>;
  }

  if (!open) {
    return (
      <button style={s.collapsed} onClick={() => setOpen(true)}>
        <span style={s.chevron}>▶</span>
        <span style={s.bracket}>{ob}</span>
        <span style={s.summary}>{summary}</span>
        <span style={s.bracket}>{cb}</span>
      </button>
    );
  }

  const entries: [string, unknown][] = fields ?? (value as unknown[]).map((v, i) => [String(i), v]);
  return (
    <span style={s.expandedWrap}>
      <button style={s.openHeader} onClick={() => setOpen(false)}>
        <span style={s.chevron}>▼</span>
        <span style={s.bracket}>{ob}</span>
      </button>
      <div style={s.children}>
        {entries.map(([key, val], i) => (
          <div key={key} style={s.entry}>
            {!isArray && (
              <>
                <span style={s.key}>"{key}"</span>
                <span style={s.colon}>: </span>
              </>
            )}
            <JsonNode value={val} depth={depth + 1} defaultOpenDepth={defaultOpenDepth} />
            {i < entries.length - 1 && <span style={s.comma}>,</span>}
          </div>
        ))}
      </div>
      <span style={s.bracket}>{cb}</span>
    </span>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const s: Record<string, React.CSSProperties> = {
  root: {
    position: 'relative',
    fontFamily: 'monospace',
    fontSize: FONT.small,
    color: 'var(--t-text2)',
    background: 'var(--t-surface)',
    border: '1px solid var(--t-frame)',
    borderRadius: 6,
    padding: 14,
    overflowX: 'auto',
    lineHeight: 1.7,
  },
  rootInline: {
    fontFamily: 'monospace',
    fontSize: FONT.small,
    color: 'var(--t-text2)',
    background: 'none',
    border: 'none',
    padding: 0,
    lineHeight: 1.7,
  },
  actions: {
    position: 'absolute',
    top: 2,
    right: 4,
    display: 'flex',
    alignItems: 'center',
  },
  // Share the opening brace's line and let the tree below use the full width.
  inlineActions: {
    float: 'right',
    display: 'flex',
    alignItems: 'center',
    height: '1.7em',
  },
  // primitive values
  null: { color: 'var(--t-text4)' },
  bool: { color: 'var(--t-warn)' },
  num: { color: 'var(--t-accent)' },
  str: { color: 'var(--t-ok)' },
  // structural
  bracket: { color: 'var(--t-text2)' },
  key: { color: 'var(--t-accent2)' },
  colon: { color: 'var(--t-text4)' },
  comma: { color: 'var(--t-text4)' },
  summary: {
    color: 'var(--t-text4)',
    fontStyle: 'italic',
    margin: '0 4px',
  },
  chevron: {
    fontSize: 8,
    color: 'var(--t-text4)',
    marginRight: 3,
    display: 'inline-block',
    verticalAlign: 'middle',
  },
  // collapsed: entire row is a button
  collapsed: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 0,
    background: 'none',
    border: 'none',
    padding: 0,
    cursor: 'pointer',
    fontFamily: 'monospace',
    fontSize: FONT.small,
    color: 'inherit',
    lineHeight: 'inherit',
  },
  // expanded: header button just toggles (shows ▼ + open bracket)
  openHeader: {
    display: 'inline-flex',
    alignItems: 'center',
    background: 'none',
    border: 'none',
    padding: 0,
    cursor: 'pointer',
    fontFamily: 'monospace',
    fontSize: FONT.small,
    color: 'inherit',
    lineHeight: 'inherit',
  },
  expandedWrap: {
    display: 'inline',
  },
  children: {
    paddingLeft: 16,
    borderLeft: '1px solid var(--t-frame)',
    marginLeft: 4,
    display: 'block',
  },
  entry: {
    display: 'block',
    lineHeight: 1.7,
  },
};
