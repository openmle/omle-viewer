import { useState } from 'react';
import type { Tree } from '@openmle/omle';
import { formatNumber as fmt } from '../../shared/formatNumber.ts';
import { Choice } from './ChartButton.tsx';
import { splitCounts, type Bar } from './chartData.ts';

export function RankedBars({ bars, signed = false }: { bars: Bar[]; signed?: boolean }) {
  const [order, setOrder] = useState(0);
  const rows = bars.filter(b => Number.isFinite(b.value));
  const peak = rows.reduce((m, b) => Math.max(m, Math.abs(b.value)), 0) || 1;
  rows.sort((a, b) => order === 1 ? b.value - a.value : order === 2 ? a.value - b.value : Math.abs(b.value) - Math.abs(a.value));
  const visible = rows.slice(0, 15);
  if (!visible.length) return <p>No values available for this selection.</p>;
  return <>
    <div className="chart-controls">
      {signed && <Choice label="Order" items={['Largest magnitude', 'Highest first', 'Lowest first']} value={order} onChange={setOrder} />}
      <small>{visible.length} of {rows.length} features</small>
    </div>
    <div className="chart-bars">
      {visible.map(({ label, value }, i) => {
        const size = Math.abs(value) / peak * (signed ? 50 : 100);
        return <div className="chart-bar" key={i} title={label + ' · ' + value}>
          <code>{label}</code>
          <div className={signed ? 'signed' : ''}>
            <i style={{ left: (signed ? 50 : 0) - (value < 0 ? size : 0) + '%', width: size + '%',
              background: value < 0 ? 'var(--t-err)' : 'var(--t-edge-in)' }} />
          </div>
          <code>{fmt(value)}</code>
        </div>;
      })}
    </div>
  </>;
}

export function CoefficientChart({ data, width, names, title = 'Feature coefficients' }: {
  data: number[]; width: number; names: string[]; title?: string;
}) {
  const [row, setRow] = useState(0);
  const count = Math.floor(data.length / width);
  return <>
    <h3>{title}</h3>
    {count > 1 && <div className="chart-controls">
      <Choice label="Class" value={row} items={Array.from({ length: count }, (_, i) => String(i))} onChange={setRow} />
    </div>}
    <RankedBars signed bars={data.slice(row * width, (row + 1) * width).map((value, i) => ({ label: names[i] ?? 'f' + i, value }))} />
  </>;
}

export function SplitChart({ trees, names }: { trees: Tree[]; names: string[] }) {
  const [mode, setMode] = useState(0);
  return <>
    <h3>Feature use across {trees.length === 1 ? 'the tree' : trees.length + ' trees'}</h3>
    <div className="chart-controls">
      <Choice label="Count" value={mode} onChange={setMode}
        items={trees.length > 1 ? ['All splits', 'Root splits', 'Trees using each feature'] : ['All splits', 'Root split']} />
    </div>
    <RankedBars bars={splitCounts(trees, names, (['all', 'roots', 'trees'] as const)[mode])} />
  </>;
}
