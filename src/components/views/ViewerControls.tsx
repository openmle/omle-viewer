import { useState, type ReactNode } from 'react';
import type { Cell } from '../../transformations.ts';
import { formatNumber } from '../shared/formatNumber.ts';

export function fmt(value: Cell) {
  if (value === undefined) return '—';
  if (typeof value === 'number') return formatNumber(value);
  return value === '' ? '""' : String(value);
}

export function Value({ value }: { value: Cell }) {
  return <code title={value === undefined ? 'Value unavailable' : String(value)}>{fmt(value)}</code>;
}

export function Results<T>({ items, search, controls, children, label = 'Search transformation', pageSize = 80 }: {
  label?: string; pageSize?: number;
  items: T[]; search: (item: T) => string; controls?: ReactNode; children: (page: T[]) => ReactNode;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const text = query.trim().toLowerCase();
  const matches = text ? items.filter(item => search(item).toLowerCase().includes(text)) : items;
  const last = Math.max(0, Math.ceil(matches.length / pageSize) - 1);
  const current = Math.min(page, last);
  return <>
    <div className="tx-tools">
      <input type="search" placeholder="Search…" aria-label={label} value={query}
        onChange={e => { setQuery(e.target.value); setPage(0); }} />
      {controls}
      <span role="status">{matches.length} of {items.length}</span>
      {last > 0 && <>
        <button disabled={!current} onClick={() => setPage(current - 1)}>Previous</button>
        {current + 1} / {last + 1}
        <button disabled={current === last} onClick={() => setPage(current + 1)}>Next</button>
      </>}
    </div>
    {matches.length ? children(matches.slice(current * pageSize, (current + 1) * pageSize))
      : <p className="tx-empty" role="status">No matching entries</p>}
  </>;
}

export function Meter({ value, max, signed = false }: { value: number; max: number; signed?: boolean }) {
  const fraction = max > 0 ? Math.min(1, Math.abs(value) / max) : 0;
  return <div className={signed ? 'tx-meter signed' : 'tx-meter'} title={fmt(value)}>
    <i className={value < 0 ? 'negative' : ''} style={{ width: fraction * (signed ? 50 : 100) + '%' }} />
  </div>;
}

export function Distribution({ title, items }: {
  title: string;
  items: { label: string; value: number; detail?: string; selected?: boolean }[];
}) {
  const total = items.reduce((sum, item) => sum + item.value, 0);
  if (!items.length) return null;
  return <section aria-label={title}>
    <div className="tx-section">{title}</div>
    <div className="model-split">
      {items.map(({ label, value, detail, selected }, i) => (
        <div key={i} aria-current={selected || undefined}>
          <span><b>{selected && '✓ '}{label}</b>{detail && <small>{detail}</small>}
            <code title={String(value)}>{total > 0 ? (100 * value / total).toFixed(1) + '%' : '—'}</code>
          </span>
          <Meter value={value} max={total} />
        </div>
      ))}
    </div>
  </section>;
}
