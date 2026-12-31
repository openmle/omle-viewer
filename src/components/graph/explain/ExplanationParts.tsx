import { useId, useState, type ReactNode } from 'react';
import { display } from '../../../calculation.ts';

// Keep a selected tree accessible when the dedicated viewer moves beyond the preview.
export function ExplanationList<T>({ items, label, pinned, children }: {
  items: T[]; label: string; pinned?: T; children: (item: T, index: number) => ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const preview = items.slice(0, 5);
  if (pinned !== undefined && !preview.includes(pinned)) preview[preview.length - 1] = pinned;
  return <>
    <ol className="calc-list" id={id} aria-label={label} data-expanded={expanded || undefined}>
      {(expanded ? items : preview).map(children)}
    </ol>
    {items.length > preview.length && <button className="calc-more" aria-controls={id} aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>
      {expanded ? 'Show fewer ' + label : 'Show all ' + items.length + ' ' + label}
    </button>}
  </>;
}

export function BreakdownHeader({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="calc-header"><strong>{title}</strong>{children}</div>;
}

export function Metric({ label, value }: { label: string; value: number | undefined }) {
  return <span>{label} <b title={String(value ?? '')}>{display(value)}</b></span>;
}

export function ValueBar({ value, max }: { value: number; max: number }) {
  const percent = max > 0 && Number.isFinite(value) ? Math.min(100, Math.abs(value) / max * 100) : 0;
  return <span aria-hidden="true" className="calc-bar">
    <span className={value < 0 ? 'negative' : undefined} style={{ width: percent + '%' }} />
  </span>;
}

export function TreeRow({ index, open, onToggle, summary, splits, children }: {
  index: number; open: boolean; onToggle: () => void; summary: ReactNode; splits?: number; children: ReactNode;
}) {
  return <li className="trace-tree">
    <button className="trace-toggle" aria-expanded={open} onClick={onToggle}>
      <span><span aria-hidden="true">{open ? '▾' : '▸'}</span> Tree #{index}</span>
      <span>{summary}</span>
      {splits !== undefined && <span>{splits} {splits === 1 ? 'split' : 'splits'}</span>}
    </button>
    {open && children}
  </li>;
}
