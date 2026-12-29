import { useMemo, useState } from 'react';
import { quantilePosition, quantileTable } from '../../quantiles.ts';
import { cell } from '../../transformations.ts';
import { fmt, Results, Value, type Trace } from './TransformationControls.tsx';

export function QuantileView({ model, node, slots, step, row, output }: Trace) {
  const [feature, setFeature] = useState(0);
  const table = useMemo(() => quantileTable(model, node), [model, node]);
  const curve = table?.feature(feature);
  if (!table) return <p className="tx-empty">Quantile levels or reference values are missing or inconsistent.</p>;
  const input = slots[feature]?.value;
  const position = curve && quantilePosition(curve, input);
  return <>
    <div className="tx-formula">
      <code>{table.normal ? 'Output = clipped inverse normal CDF of q' : 'Output = quantile level q'}</code>
      <span>{table.normal ? 'Normal' : 'Uniform'} distribution</span>
    </div>
    <div className="tx-tools">
      <select aria-label="Input feature" value={feature} onChange={e => setFeature(Number(e.target.value))}>
        {Array.from({ length: table.count }, (_, i) => <option key={i} value={i}>
          {i} · {slots[i]?.name ?? node.outputs?.[0]?.field_names?.[i] ?? 'Feature ' + i}
        </option>)}
      </select>
      {step && <div>Input <Value value={input} /> → {position && <>q <Value value={position.q} /> → </>}
        Output <Value value={cell(output, row, feature)} /></div>}
    </div>
    {curve ? <>
      <QuantilePlot {...curve} position={position} />
      {position && <div className="tx-formula"><code>{position.formula}</code></div>}
      <Results key={feature} items={curve.values.map((value, i) => ({ value, i, q: curve.levels[i] }))}
        search={item => [item.i, item.value, item.q].join(' ')}>
        {page => <table>
          <thead><tr><th>#</th><th>Fitted value</th><th>Quantile level (q)</th><th>Percentile</th></tr></thead>
          <tbody>{page.map(({ value, i, q }) => <tr key={i}
            className={position && i >= position.lo && i <= position.hi ? 'tx-match' : ''}>
            <td>{i}</td><td><Value value={value} /></td><td><Value value={q} /></td><td>{fmt(q * 100)}%</td>
          </tr>)}</tbody>
        </table>}
      </Results>
    </> : <p className="tx-empty">This feature has invalid reference values.</p>}
  </>;
}

function QuantilePlot({ values, levels, position }: {
  values: number[]; levels: number[]; position: ReturnType<typeof quantilePosition>;
}) {
  const min = values[0], max = values[values.length - 1];
  const x = (v: number) => max === min ? 310 : 56 + 508 * Math.min(1, Math.max(0, (v - min) / (max - min)));
  const y = (q: number) => 174 - 156 * q;
  // Bound SVG size while preserving the active interpolation interval.
  const stride = Math.ceil(values.length / 1200);
  const points = [];
  for (let i = 0; i < values.length; i++) {
    if (i % stride === 0 || i === values.length - 1 || i === position?.lo || i === position?.hi) {
      points.push(x(values[i]) + ',' + y(levels[i]));
    }
  }
  return <svg className="tx-quantiles" viewBox="0 0 620 220" role="img"
    aria-label={'Fitted value versus quantile level' + (position ? ', ' + position.formula : '')}>
    {[0, 0.25, 0.5, 0.75, 1].map(q => <g key={q}>
      <line x1={56} x2={564} y1={y(q)} y2={y(q)} stroke="var(--t-frame)" />
      <text x={46} y={y(q) + 4} textAnchor="end">{q * 100}%</text>
    </g>)}
    <polyline points={points.join(' ')} stroke="var(--t-accent2)" strokeWidth={2.5} fill="none" />
    {values.length <= 50 && values.map((v, i) =>
      <circle key={i} cx={x(v)} cy={y(levels[i])} r={3} fill="var(--t-accent2)"><title>{v} → {levels[i]}</title></circle>)}
    {position && <g transform={`translate(${x(position.input)} ${y(position.q)})`}>
      <path d={`M${56 - x(position.input)} 0 H0 V${174 - y(position.q)}`} stroke="var(--t-ok)" strokeDasharray="4 3" fill="none" />
      <circle r={5} stroke="var(--t-bg)" strokeWidth={2} fill="var(--t-ok)" />
    </g>}
    <text x={x(min)} y={192} textAnchor="middle">{fmt(min)}</text>
    {max !== min && <text x={x(max)} y={192} textAnchor="middle">{fmt(max)}</text>}
    <text x={310} y={212} textAnchor="middle">Fitted value</text>
  </svg>;
}
