import { useMemo, useState } from 'react';
import { operatorReport } from '../../operators/index.ts';
import type { Plot } from '../../operators/report.ts';
import { fmt, Results, Value, type Trace } from './TransformationControls.tsx';

export function OperatorView(trace: Trace) {
  const [choice, setChoice] = useState<number>();
  const [activeOnly, setActiveOnly] = useState(false);
  const [rank, setRank] = useState(false);
  const report = useMemo(() => operatorReport(trace), [trace]);
  const { selector } = report;
  const outputs = selector?.outputs;
  const index = choice ?? selector?.initial ?? 0;
  const { items, headings, detail, metric, plot, empty } = useMemo(() => report.panel(index), [report, index]);
  const magnitude = (v?: number) => v && Number.isFinite(v) ? Math.abs(v) : 0;
  const signed = items.some(item => (item.bar ?? 0) < 0);
  const max = items.reduce((m, item) => Math.max(m, magnitude(item.bar)), 0) || 1;
  const matches = items.filter(item => item.active);
  const visible = activeOnly && trace.step ? matches : items;
  const sorted = rank && metric ? [...visible].sort((a, b) => magnitude(b.bar) - magnitude(a.bar)) : visible;
  return <>
    <div className="tx-formula"><code>{report.rule}</code><span>{report.settings}</span></div>
    {(selector || detail) && <div className="tx-tools">
      {selector && <label>{selector.label}
        <select value={index} onChange={e => { setChoice(Number(e.target.value)); setActiveOnly(false); }}>
          {selector.choices.map((label, i) => <option key={i} value={i}>{label}</option>)}
        </select>
      </label>}
      {detail && <div className="tx-detail">{detail}</div>}
    </div>}
    {outputs && <div className="tx-strip tx-scores">
      {outputs.slice(0, 50).map((v, i) => <button key={i} aria-pressed={index === i}
        onClick={() => setChoice(i)}>{selector?.choices[i]} · {fmt(v)}</button>)}
    </div>}
    {plot && <Curve plot={plot} />}
    {!items.length ? <p className="tx-empty">{empty ?? 'No entries available.'}</p> :
      <Results key={index} items={sorted} search={item => item.cells.join(' ')} controls={<>
        {metric && <label><input type="checkbox" checked={rank} onChange={e => setRank(e.target.checked)} />Largest magnitude first</label>}
        {trace.step && (matches.length > 0 || activeOnly) && <label>
          <input type="checkbox" checked={activeOnly} onChange={e => setActiveOnly(e.target.checked)} />
          Highlighted only ({matches.length})</label>}
      </>}>
        {page => <table>
          <thead><tr>{headings.map((heading, i) => <th key={i}>{heading}</th>)}{metric && <th>{metric} magnitude</th>}</tr></thead>
          <tbody>{page.map((item, i) => <tr key={i} className={item.active ? 'tx-match' : ''}>
            {item.cells.map((v, c) => <td key={c}>{typeof v === 'string' && v ? v : <Value value={v} />}</td>)}
            {metric && <td>{item.bar === undefined ? '—' :
              <div className={signed ? 'tx-meter signed' : 'tx-meter'} title={fmt(item.bar)}>
                <i className={item.bar < 0 ? 'negative' : ''} style={{ width: (signed ? 50 : 100) * magnitude(item.bar) / max + '%' }} />
              </div>}</td>}
          </tr>)}</tbody>
        </table>}
      </Results>}
  </>;
}

function Curve({ plot }: { plot: Plot }) {
  const { x, series, marker, knots } = plot;
  const values = series.flatMap(s => s.values).filter(Number.isFinite);
  if (!x.length || !values.length || !x.every(Number.isFinite)) return null;
  const a = x[0], b = x[x.length - 1];
  const low = values.reduce((m, v) => Math.min(m, v), 0);
  const high = values.reduce((m, v) => Math.max(m, v), 0);
  const px = (v: number) => 70 + (v - a) / (b - a || 1) * 490;
  const py = (v: number) => 172 - (v - low) / (high - low || 1) * 150;
  const color = (i: number) => series.length === 1 ? 'var(--t-accent2)' : 'hsl(' + (212 + i * 137) % 360 + ' 66% 50%)';
  return <><svg className="tx-quantiles" viewBox="0 0 620 218" role="img" aria-label={series.map(s => s.name).join(', ')}>
    {[high, (high + low) / 2, low].map((v, i) => <g key={i}>
      <line x1={70} x2={560} y1={py(v)} y2={py(v)} stroke="var(--t-frame)" />
      <text x={62} y={py(v) + 4} textAnchor="end">{fmt(v)}</text>
    </g>)}
    {knots?.filter(v => v >= a && v <= b).slice(0,100).map((v, i) =>
      <line key={i} x1={px(v)} x2={px(v)} y1={22} y2={172} stroke="var(--t-frame)" strokeDasharray="3 4" />)}
    {series.map(({ values, name }, i) => <polyline key={i} fill="none" strokeWidth={2}
      stroke={color(i)}
      points={values.map((v, j) => Number.isFinite(v) ? px(x[j]) + ',' + py(v) : '').join(' ')}>
      <title>{name}</title>
    </polyline>)}
    {marker !== undefined && marker >= a && marker <= b &&
      <line x1={px(marker)} x2={px(marker)} y1={12} y2={178} stroke="var(--t-ok)" strokeWidth={2} strokeDasharray="5 3" />}
    <text x={70} y={193} textAnchor="middle">{fmt(a)}</text>
    <text x={560} y={193} textAnchor="middle">{fmt(b)}</text>
    <text x={315} y={207} textAnchor="middle">Input value</text>
  </svg>
    {series.length > 1 && <div className="tx-curve-key">
      {series.map(({ name }, i) => <span key={i}><i style={{ backgroundColor: color(i) }} />{name}</span>)}
    </div>}
  </>;
}
