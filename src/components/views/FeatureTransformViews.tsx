import { useMemo, useState } from 'react';
import { formatDtype } from '../shared/tensorValue.ts';
import { conversionRows, lookupRows, polynomialTerms, projectionMatrix, projectionRows } from '../../featureTransforms.ts';
import { cell, type Cell } from '../../transformations.ts';
import { fmt, Results, Value, type Trace } from './TransformationControls.tsx';
import { ChartButton } from './charts/ChartButton.tsx';
import { RankedBars } from './charts/RankCharts.tsx';

function typePair({ node, model, slots, step, output }: Trace, index = 0) {
  const name = slots[index]?.source;
  const producer = model.nodes?.find(n => n.outputs?.some(o => o.name === name));
  const source = producer?.outputs?.find(o => o.name === name) ?? model.inputs?.find(i => i.name === name);
  const recorded = step?.inputs[name]?.dtype;
  const from = source?.type?.dtype ?? recorded ?? '—';
  const to = node.attributes?.find(a => a.name === 'output_dtype')?.s ?? node.outputs?.[0]?.type?.dtype ?? output?.dtype ?? '—';
  const traceFrom = recorded ?? from, traceTo = output?.dtype ?? to;
  const trace = traceFrom !== from || traceTo !== to ? <span>Trace · {formatDtype(traceFrom)} → {formatDtype(traceTo)}</span> : null;
  return { from, to, trace };
}

// The difference between two casts can be smaller than the viewer's
// usual four significant digits. Keep both numbers at full precision.
function exact(value: Cell) {
  return typeof value === 'number' ? Object.is(value, -0) ? '−0' : String(value) : fmt(value);
}

export function Conversion(trace: Trace) {
  const { model, node, slots, step, output, row, kind } = trace;
  const [only, setOnly] = useState(false);
  const impute = kind === 'Imputer';
  const fields = conversionRows(model, node, slots, output, row);
  const showOutputFeature = impute && fields.some(f => f.outputName);
  const changed = fields.filter(f => f.changed && (!impute || f.missing));
  const { from, to, trace: recorded } = typePair(trace);
  const rule = to === 'FLOAT32' ? 'Round to float32 precision'
    : to === 'INT32' || to === 'INT64' ? 'Truncate toward zero' : 'Convert numeric values';
  const fills = node.attributes?.some(a => a.name === 'fill_tensor');
  return <>
    <div className="tx-formula">
      {impute ? <><code>Missing → fill value</code><span>{fills ? 'Per-feature fills' : 'Shared fill'}</span></>
        : <><code>{formatDtype(from)} → {formatDtype(to)}</code><span>{rule}</span>
          {recorded}</>}
    </div>
    <Results items={step && only ? changed : fields} search={f => [f.index, f.name, f.outputName].join(' ')}
      controls={step && <label><input type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)} />
        {impute ? 'Replaced' : 'Changed'} only ({changed.length})</label>}>
      {page => <table>
        <thead><tr><th>#</th><th>{impute ? 'Input feature' : 'Feature'}</th>
          {showOutputFeature && <th>Output feature</th>}
          {impute && <th>Fill value</th>}
          {step ? <><th>{impute ? 'Input value' : 'Input'}</th><th>{impute ? 'Output value' : 'Output'}</th><th>Status</th></>
            : !impute && <><th>Input type</th><th>Output type</th></>}</tr></thead>
        <tbody>{page.map(f => <tr key={f.index} className={f.changed ? 'tx-match' : ''}>
          <td>{f.index}</td><td>{f.name}</td>
          {showOutputFeature && <td>{f.outputName ?? '—'}</td>}
          {impute && <td className="tx-highlight"><Value value={f.fill} /></td>}
          {step ? <>
            <td><code>{exact(f.input)}</code></td><td><code>{exact(f.result)}</code></td>
            <td>{!f.known ? '—' : !f.changed ? 'Unchanged' : impute && f.missing ? 'Replaced' : 'Changed'}</td>
          </> : !impute && <><td>{formatDtype(from)}</td><td className="tx-highlight">{formatDtype(to)}</td></>}
        </tr>)}</tbody>
      </table>}
    </Results>
  </>;
}

export function Lookup(trace: Trace) {
  const { model, node, slots, step, output, row } = trace;
  const [index, setIndex] = useState(0);
  const [only, setOnly] = useState(false);
  const current = slots[index] ?? slots[0];
  const mapping = lookupRows(model, node, current?.value);
  if (!mapping) return <p className="tx-empty">Lookup keys and values are missing or have different lengths.</p>;
  const { entries, fallback, missing, rule } = mapping;
  const { from, to, trace: recorded } = typePair(trace, current?.index);
  return <>
    <div className="tx-formula">
      <code>{formatDtype(from)} → {formatDtype(to)}</code>{recorded}
      <span>Default {fallback === undefined ? '· missing' : <Value value={fallback} />}</span>
      <span>Missing input {missing === undefined ? '· missing' : <Value value={missing} />}</span>
    </div>
    {step && <div className="tx-tools">
      {slots.length > 1 && <select aria-label="Input feature" value={current.index} onChange={e => setIndex(Number(e.target.value))}>
        {slots.map(s => <option key={s.index} value={s.index}>{s.name}</option>)}
      </select>}
      <b>{rule ?? 'Input unavailable'}</b>
      <Value value={current?.value} /> → <Value value={cell(output, row, current?.index)} />
    </div>}
    <Results items={only && step ? entries.filter(e => e.matched) : entries}
      search={e => exact(e.key) + ' ' + exact(e.value)}
      controls={step && <label><input type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)} /> Matched only</label>}>
      {page => <table>
        <thead><tr><th>#</th><th>Key</th><th>Mapped value</th></tr></thead>
        <tbody>{page.map(e => <tr key={e.index} className={e.matched ? 'tx-match' : ''}>
          <td>{e.index}</td><td><code>{exact(e.key)}</code></td><td><code>{exact(e.value)}</code></td>
        </tr>)}</tbody>
      </table>}
    </Results>
  </>;
}

export function Polynomial({ model, node, slots, step, row, output }: Trace) {
  const [degree, setDegree] = useState(-1);
  const [feature, setFeature] = useState(-1);
  const width = slots.length;
  const expansion = useMemo(() => polynomialTerms(model, node, width), [model, node, width]);
  if (!expansion) return <p className="tx-empty">Polynomial parameters are missing or inconsistent.</p>;
  const { terms, limited } = expansion;
  const names = Array.from({ length: expansion.width }, (_, i) => slots[i]?.name ?? 'x' + i);
  const counts = new Map<number, number>();
  for (const t of terms) counts.set(t.degree, (counts.get(t.degree) ?? 0) + 1);
  const filtered = terms.filter(t => (degree < 0 || t.degree === degree) &&
    (feature < 0 || t.factors.some(f => f.index === feature)));
  return <>
    <div className="tx-formula">
      <code>{names.length} inputs → {limited ? 'partial expansion' : terms.length + ' terms'}</code>
      {limited && <span>Preview limited to 10,000 terms through degree 64</span>}
    </div>
    <div className="tx-tools">
      <button aria-pressed={degree < 0} onClick={() => setDegree(-1)}>All degrees</button>
      {[...counts].sort(([a], [b]) => a - b).map(([d, count]) =>
        <button key={d} aria-pressed={degree === d} onClick={() => setDegree(d)}>
          {d === 0 ? 'Bias' : 'Degree ' + d} · {count}
        </button>)}
    </div>
    <Results items={filtered} search={t => [t.index, t.label, ...t.factors.map(f => names[f.index])].join(' ')}
      controls={<select aria-label="Input feature" value={feature} onChange={e => setFeature(Number(e.target.value))}>
        <option value={-1}>All inputs</option>
        {names.map((name, i) => <option key={i} value={i}>{name}</option>)}
      </select>}>
      {page => <table>
        <thead><tr><th>Slot</th><th>Term</th><th>Degree</th>{step && <th>Output</th>}</tr></thead>
        <tbody>{page.map(t => <tr key={t.index}>
          <td>{t.index}</td>
          <td>
            <div className="tx-product">{!t.factors.length && <code>1</code>}
              {t.factors.map(({ index, power }) => <button key={index} aria-pressed={feature === index}
                title={'Filter by ' + names[index]} onClick={() => setFeature(feature === index ? -1 : index)}>
                {names[index]}{power > 1 && <sup>{power}</sup>}
                {step && <Value value={slots[index]?.value} />}
              </button>)}
            </div>
            {t.label && t.label !== t.factors.map(f => names[f.index]).join(' ') &&
              <small className="tx-label">{t.label}</small>}
          </td>
          <td>{t.degree}</td>
          {step && <td className="tx-highlight"><Value value={cell(output, row, t.index)} /></td>}
        </tr>)}</tbody>
      </table>}
    </Results>
  </>;
}

export function Projection({ node, model, slots, step, row, output }: Trace) {
  const [component, setComponent] = useState(0);
  const [sort, setSort] = useState('weight');
  const matrix = useMemo(() => projectionMatrix(model, node), [model, node]);
  if (!matrix) return <p className="tx-empty">Projection parameters are missing or inconsistent.</p>;
  const { components, means, intercepts } = matrix;
  const fields = projectionRows(matrix, slots, component);
  const metric = step && sort === 'contribution' ? 'contribution' : 'weight';
  const magnitude = (value = 0) => Number.isFinite(value) ? Math.abs(value) : 0;
  const peak = fields.reduce((m, f) => Math.max(m, magnitude(f[metric])), 0) || 1;
  if (sort !== 'order') fields.sort((a, b) => magnitude(b[metric]) - magnitude(a[metric]));
  const title = metric === 'weight' ? 'Weight' : 'Calculated contribution';
  return <>
    <div className="tx-formula">
      <code>{matrix.width} features → {components.length} components</code>
      <ChartButton title={components[component]}>
        <h3>{title}</h3>
        <RankedBars signed bars={fields.map(f => ({ label: f.name, value: f[metric] ?? NaN }))} />
      </ChartButton>
    </div>
    <div className="tx-tools">
      <label>Component
        <select value={component} onChange={e => setComponent(Number(e.target.value))}>
          {components.map((name, i) => <option key={i} value={i}>{name}</option>)}
        </select>
      </label>
      {!!intercepts.length && <span>Intercept <Value value={intercepts[component]} /></span>}
      {step && <span>Output <Value value={cell(output, row, component)} /></span>}
    </div>
    <Results items={fields} search={f => f.index + ' ' + f.name} controls={
      <select aria-label="Sort features" value={sort} onChange={e => setSort(e.target.value)}>
        <option value="weight">Weight magnitude ↓</option>
        {step && <option value="contribution">Contribution magnitude ↓</option>}
        <option value="order">Feature order</option>
      </select>}>
      {page => <table>
        <thead><tr><th>Feature</th>{!!means.length && <th>Mean</th>}<th>Weight</th>
          {step && <><th>Input</th><th>Calculated<br />contribution</th></>}<th>{metric === 'weight' ? 'Weight' : 'Contribution'} magnitude</th></tr></thead>
        <tbody>{page.map(f => <tr key={f.index}>
          <td>{f.name}</td>{!!means.length && <td><Value value={f.mean} /></td>}
          <td><Value value={f.weight} /></td>
          {step && <><td><Value value={f.input} /></td><td><Value value={f.contribution} /></td></>}
          <td><div className="tx-meter signed" title={fmt(f[metric])}>
            <i className={Number(f[metric]) < 0 ? 'negative' : ''} style={{ width: 50 * magnitude(f[metric]) / peak + '%' }} />
          </div></td>
        </tr>)}</tbody>
      </table>}
    </Results>
  </>;
}
