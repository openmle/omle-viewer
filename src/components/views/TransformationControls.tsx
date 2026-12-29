import { useState, type ReactNode } from 'react';
import type { Node, OMLEModel, SerializedTensor, StepSnapshot } from '@openmle/omle';
import type { TransformationKind } from '../../modelViewer.ts';
import type { Cell, SourceSlot } from '../../transformations.ts';
import { formatNumber } from '../shared/formatNumber.ts';

export type Props = { node: Node; model: OMLEModel; kind: TransformationKind };
export type Trace = Props & { slots: SourceSlot[]; step?: StepSnapshot; output?: SerializedTensor; row: number };

export function fmt(value: Cell) {
  if (value === undefined) return '—';
  if (typeof value === 'number') return formatNumber(value);
  return value === '' ? '""' : String(value);
}

export function Value({ value }: { value: Cell }) {
  return <code title={value === undefined ? 'Value unavailable' : String(value)}>{fmt(value)}</code>;
}

const pageSize = 80;
export function Results<T>({ items, search, controls, children }: {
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
      <input type="search" placeholder="Search…" aria-label="Search transformation" value={query}
        onChange={e => { setQuery(e.target.value); setPage(0); }} />
      {controls}
      <span>{matches.length} of {items.length}</span>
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
