import { useState, type ReactNode } from 'react';
import type { TensorValue } from '@openmle/omle';
import { useApp } from '../../../App.tsx';
import { tvFloats, tvShape } from '../../shared/tensorValue.ts';
import { formatNumber as fmt } from '../../shared/formatNumber.ts';
import { Choice, palette } from './ChartButton.tsx';
import { extent, gaussianDensity, sampleRows } from './chartData.ts';

type Range = [number, number];
const ratio = (v: number, [a, b]: Range) => (v - a) / (b - a);
const featureList = (names: string[], width: number) =>
  Array.from({ length: width }, (_, i) => names[i] ?? 'f' + i);

function Axes({ x, y, children }: { x: Range; y: Range; children: ReactNode }) {
  const ticks = (range: Range, count: number) => Array.from({ length: count + 1 }, (_, i) =>
    fmt(range[0] + i / count * (range[1] - range[0])));
  return <div className="chart-plot">
    <div className="chart-y">{ticks(y, 4).reverse().map((n, i) => <code key={i}>{n}</code>)}</div>
    <div className="chart-grid">{children}</div>
    <div className="chart-x">{ticks(x, 2).map((n, i) => <code key={i}>{n}</code>)}</div>
  </div>;
}

interface ScatterProps {
  title: string;
  names: string[];
  data: ArrayLike<number>;
  width: number;
  labels?: string[];
  groups?: ArrayLike<number>;
  targets?: ArrayLike<number>;
}

export function ScatterChart({ title, names, data, width, groups, labels, targets }: ScatterProps) {
  const [x, setX] = useState(0);
  const [y, setY] = useState(1);
  const [selected, setSelected] = useState(0);
  const features = featureList(names, width);
  const total = Math.floor(data.length / width);
  // Bound SVG size and sample across the whole tensor, including class-ordered vectors.
  const points = sampleRows(total).map(row => ({
    row, x: data[row * width + x], y: width > 1 ? data[row * width + y] : row,
    group: labels ? row : groups?.[row],
  })).filter(p => Number.isFinite(p.x) && Number.isFinite(p.y));
  const classes = Array.from(new Set(points.map(p => p.group))).filter(g => g != null).sort((a,b) => a-b);
  const colors = new Map(classes.map((g, i) => [g, palette[i % palette.length]]));
  const xr = extent(points.map(p => p.x)), yr = extent(points.map(p => p.y));
  const current = points.find(p => p.row === selected) ?? points[0];
  const label = (i: number) => labels ? 'Cluster ' + labels[i] : 'Row ' + i;
  return <>
    <h3>{title}</h3>
    <div className="chart-controls">
      <Choice label="X" items={features} value={x} onChange={i => { if (i === y) setY(x); setX(i); }} />
      {width > 1
        ? <Choice label="Y" items={features} value={y} onChange={i => { if (i === x) setX(y); setY(i); }} />
        : <small>Y · Row index</small>}
    </div>
    <div className="chart-legend">
      {classes.length <= 12 && classes.map(g =>
        <span key={g}><i style={{ background: colors.get(g) }} />{labels ? label(g) : 'Class ' + g}</span>)}
      <small>{points.length} of {total} points</small>
    </div>
    {!current && <p>No finite points for these axes.</p>}
    {current && <>
      <Axes x={xr} y={yr}>
        <svg width="100%" height="100%" aria-label={title}>
          {points.map(p => <circle key={p.row} cx={ratio(p.x, xr) * 100 + '%'} cy={(1-ratio(p.y, yr)) * 100 + '%'}
            r={labels ? 8 : 4} fill={p.group == null ? palette[0] : colors.get(p.group)}
            opacity={p === current ? 1 : .68} onClick={() => setSelected(p.row)}>
            <title>{label(p.row)} · {fmt(p.x)}, {fmt(p.y)}</title>
          </circle>)}
          <circle cx={ratio(current.x, xr)*100 + '%'} cy={(1-ratio(current.y, yr))*100 + '%'}
            r={labels ? 12 : 8} stroke="var(--t-text)" strokeWidth={1.5} fill="none" pointerEvents="none" />
        </svg>
      </Axes>
      <div className="chart-controls chart-selection">
        <Choice label="Inspect" value={points.indexOf(current)} items={points.map(p => label(p.row))}
          onChange={i => setSelected(points[i].row)} />
        <code>X {fmt(current.x)} · Y {fmt(current.y)}</code>
        {!labels && current.group != null && <strong>Class {current.group}</strong>}
        {targets && <strong>Target {fmt(targets[current.row])}</strong>}
      </div>
    </>}
  </>;
}

// Decode support vectors only when the chart is open.
export function VectorChart({ tensor, names, title, counts }: {
  tensor: TensorValue; names: string[]; title: string; counts?: number[];
}) {
  const { state: { model } } = useApp();
  const data = tvFloats(tensor, model);
  const [rows, width] = tvShape(tensor, model);
  if (!width || !data?.length) return <p>Vector data unavailable.</p>;
  const groups = counts?.reduce((sum, n) => sum + n, 0) === rows && rows * width === data.length && counts.every(n => Number.isInteger(n) && n >= 0)
    ? counts.flatMap((n, i) => Array<number>(n).fill(i)) : undefined;
  return <ScatterChart {...{ names, title, data, width, groups }} />;
}

export function GaussianChart({ means, variances, width, names }: {
  means: number[]; variances: number[]; width: number; names: string[];
}) {
  const [feature, setFeature] = useState(0);
  const series = Array.from({ length: Math.floor(means.length / width) }, (_, i) => {
    const k = i * width + feature;
    return { mean: means[k], variance: variances[k], sd: Math.sqrt(variances[k]), i };
  }).filter(s => Number.isFinite(s.mean) && Number.isFinite(s.sd) && s.sd > 0);
  const xr = extent(series.flatMap(s => [s.mean - 3*s.sd, s.mean + 3*s.sd]));
  const peak = series.reduce((m, s) => Math.max(m, gaussianDensity(s.mean, s.mean, s.variance)), 0);
  return <>
    <h3>Gaussian density by class</h3>
    <div className="chart-controls">
      <Choice label="Feature" items={featureList(names, width)} value={feature} onChange={setFeature} />
    </div>
    <div className="chart-legend">
      {series.map(({ mean, sd, i }) => <span key={i}><i style={{ background: palette[i % palette.length] }} />
        Class {i} · μ {fmt(mean)} · σ {fmt(sd)}</span>)}
    </div>
    {peak > 0 && <Axes x={xr} y={[0, peak * 1.05]}>
      <svg viewBox="0 0 100 100" width="100%" height="100%" preserveAspectRatio="none" aria-label="Probability density">
        {series.map(({ mean, variance, sd, i }) => {
          const color = palette[i % palette.length];
          const line = Array.from({ length: 161 }, (_, j) => {
            const x = mean + sd * (j - 80) / 20;
            return [100 * ratio(x, xr), 100 * (1 - gaussianDensity(x, mean, variance) / (peak * 1.05))].join(',');
          }).join(' ');
          return <g key={i}>
            <polygon points={line} fill={color} opacity={.12} />
            <polyline points={line} fill="none" stroke={color} vectorEffect="non-scaling-stroke" strokeWidth="2.5" />
          </g>;
        })}
      </svg>
    </Axes>}
    {series.length < Math.floor(means.length / width) && <small>Only classes with a finite mean and positive finite variance are shown.</small>}
  </>;
}
