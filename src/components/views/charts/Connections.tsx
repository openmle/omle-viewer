import { useState } from 'react';
import { formatNumber as fmt } from '../../shared/formatNumber.ts';
import { metrics, type Metric, type Rule } from '../../../associationRules.ts';
import { Choice, palette } from './ChartButton.tsx';

interface Link { from: string; to: string; value: number; score: string; id: number }

function Connections({ links, left, right, signed = false }: {
  links: Link[]; left: string; right: string; signed?: boolean;
}) {
  const [selected, select] = useState<number>();
  const current = links.find(link => link.id === selected) ?? links[0];
  if (!current) return <p>No connections available.</p>;
  const src = Array.from(new Set(links.map(l => l.from))).sort();
  const dest = Array.from(new Set(links.map(l => l.to))).sort();
  const max = links.reduce((m, l) => Math.max(m, Math.abs(l.value)), 0) || 1;
  const color = (l: Link) => signed ? (l.value < 0 ? 'var(--t-err)' : palette[0]) : palette[dest.indexOf(l.to) % palette.length];
  const column = (items: string[], side: 'from' | 'to') => <div>
    {items.map(item => <button key={item} type="button" aria-pressed={current[side] === item}
      title={item} onClick={() => select(links.find(l => l[side] === item)?.id)}>{item}</button>)}
  </div>;
  return <>
    <div className="chart-ends"><strong>{left}</strong><strong>{right}</strong></div>
    <div className="chart-links" style={{ height: Math.max(4, src.length, dest.length) * 32 }}>
      {column(src, 'from')}
      <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {[...links.filter(l => l !== current), current].map(l => {
          const a = (src.indexOf(l.from) + .5) * 100 / src.length;
          const b = (dest.indexOf(l.to) + .5) * 100 / dest.length;
          return <path key={l.id} d={'M0 ' + a + ' C45 ' + a + ' 55 ' + b + ' 100 ' + b}
            fill="none" vectorEffect="non-scaling-stroke" strokeWidth={1 + 7 * Math.abs(l.value) / max}
            stroke={color(l)} opacity={l === current ? 1 : .35} onClick={() => select(l.id)}>
            <title>{l.from} → {l.to} · {l.score}</title>
          </path>;
        })}
      </svg>
      {column(dest, 'to')}
    </div>
    <div className="chart-controls chart-selection">
      <Choice label="Inspect" value={links.indexOf(current)}
        items={links.map(l => signed ? 'Input ' + l.id : 'Rule ' + (l.id + 1))} onChange={i => select(links[i].id)} />
      <strong>{current.score}</strong>
      <code>{current.from} → {current.to}</code>
    </div>
  </>;
}

export function RuleChart({ rules, scores }: { rules: Rule[]; scores: Partial<Record<Metric, number[]>> }) {
  const [metric, setMetric] = useState(0);
  const options = metrics.filter(m => scores[m]);
  const key = options[metric];
  const values = scores[key];
  const sorted = values ? rules.filter(r => Number.isFinite(values[r.index])).sort((a, b) => values[b.index] - values[a.index]) : rules;
  const links = sorted.slice(0, 12).map(r => {
    const value = values?.[r.index] ?? 1;
    const score = !values ? '' : key === 'lift' ? fmt(value) + '× lift' : fmt(value * 100) + '% ' + key;
    return { id: r.index, from: r.antecedent.join(' + '), to: r.consequent.join(' + '), score, value };
  });
  return <>
    <h3>Rule connections</h3>
    <div className="chart-controls">
      {options.length > 1 && <Choice label="Rank by" items={options} value={metric} onChange={setMetric} />}
      <small>{links.length} of {rules.length} rules{key && ' · Line width shows ' + key}</small>
    </div>
    <Connections links={links} left="If present" right="Then suggest" />
  </>;
}

export function WeightChart({ data, width, names, layer }: {
  data: number[]; width: number; names: string[]; layer: number;
}) {
  const [unit, setUnit] = useState(0);
  const count = Math.floor(data.length / width);
  const weights = data.slice(unit * width, (unit + 1) * width);
  const links = weights.map((value, i) => ({
    id: i, from: layer === 0 ? names[i] ?? 'f' + i : 'Unit ' + i,
    to: 'Unit ' + unit, value, score: 'Weight ' + fmt(value),
  })).filter(l => Number.isFinite(l.value) && l.value !== 0).sort((a,b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, 12);
  return <>
    <h3>Strongest incoming weights · Layer {layer}</h3>
    <div className="chart-controls">
      <Choice label="Output unit" value={unit} items={Array.from({length: count}, (_, i) => String(i))} onChange={setUnit} />
      <small>{links.length} of {width} inputs · Line width shows magnitude</small>
    </div>
    <div className="chart-legend">
      <span><i style={{ background: palette[0] }} />Positive</span>
      <span><i style={{ background: 'var(--t-err)' }} />Negative</span>
    </div>
    <Connections links={links} left={layer ? 'Previous layer' : 'Feature'} right="Output unit" signed />
  </>;
}
