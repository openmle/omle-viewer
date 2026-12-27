import { useRef, useState, type ReactNode } from 'react';
import './charts.css';

export function ChartButton({ title, children }: { title: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="chart-open" aria-haspopup="dialog"
      onClick={() => { setOpen(true); dialog.current?.showModal(); }}>
      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M2 14V8m6 6V2m6 12V5" stroke="currentColor" strokeWidth="2.5" />
      </svg>
      Chart
    </button>
    <dialog ref={dialog} className="model-chart" aria-label={title + ' chart'}
      onClose={() => setOpen(false)}>
      <div className="chart-heading">
        <strong>{title}</strong>
        <button type="button" aria-label="Close chart" onClick={() => dialog.current?.close()}>×</button>
      </div>
      {open && <div className="chart-body">{children}</div>}
    </dialog>
  </>;
}

export function Choice({ label, value, items, onChange }: {
  label: string; value: number; items: string[]; onChange: (index: number) => void;
}) {
  return <label>{label}
    <select value={value} onChange={e => onChange(Number(e.target.value))}>
      {items.map((text, i) => <option key={i} value={i}>{text}</option>)}
    </select>
  </label>;
}

export const palette = ['var(--t-accent)', 'var(--t-node-lbl-out)', 'var(--t-edge-out)', 'var(--t-warn)', 'var(--t-err)'];
