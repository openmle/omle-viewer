import { useState, type ReactNode } from 'react';
import { exprTree, type Expression } from '@openmle/omle';
import { type TransformationKind, viewerTitles } from '../../modelViewer.ts';
import {
  categoryIndex, cell, encoderGroups, expressionValue, inputLayout, mapSlots, refCell, scalerRows, traceSize,
  type Cell, type SourceSlot,
} from '../../transformations.ts';
import { formatExpr } from '../shared/formatExpr.ts';
import { fmt, Results, Value, type Props, type Trace } from './TransformationControls.tsx';
import { Conversion, Lookup, Polynomial, Projection } from './FeatureTransformViews.tsx';
import { OperatorView } from './OperatorView.tsx';
import { IntervalView } from './IntervalView.tsx';
import { QuantileView } from './QuantileView.tsx';
import { TextVectorView } from './TextVectorView.tsx';
import { ModelHeader } from './ModelHeader.tsx';
import { useDebugRow } from './useDebugRow.ts';
import { useModelStep } from './useModelStep.ts';
import './TransformationViewer.css';

const views = {
  Normalizer: OperatorView,
  PowerTransformer: OperatorView,
  NormContinuous: OperatorView,
  SplineTransformer: OperatorView,
  LabelEncoder: Encoder,
  TargetEncoder: Encoder,
  LabelBinarizer: OperatorView,
  MultiLabelBinarizer: OperatorView,
  FeatureHasher: OperatorView,
  FastICA: OperatorView,
  FactorAnalysis: OperatorView,
  KernelPCA: OperatorView,
  SparsePCA: Projection,
  NMF: OperatorView,
  LatentDirichletAllocation: OperatorView,
  MissingIndicator: OperatorView,
  KNNImputer: OperatorView,
  Tokenizer: OperatorView,
  RegexTokenizer: OperatorView,
  NGram: OperatorView,
  StopWordsRemover: OperatorView,
  HashingVectorizer: OperatorView,
  Word2Vec: OperatorView,
  WeightedSum: OperatorView,
  WeightedAverage: OperatorView,
  WeightedMedian: OperatorView,
  MajorityVote: OperatorView,
  WeightedMajorityVote: OperatorView,
  SAMMEVote: OperatorView,
  SoftVote: OperatorView,
  StandardScaler: Scaler, Derive: Derivation, Concat: SlotMap, TakeSlots: SlotMap,
  MinMaxScaler: Scaler, RobustScaler: Scaler, MaxAbsScaler: Scaler,
  Bucketizer: IntervalView, Discretizer: IntervalView,
  QuantileTransformer: QuantileView, CountVectorizer: TextVectorView, TfIdfTransformer: TextVectorView,
  OneHotEncoder: Encoder, OrdinalEncoder: Encoder, Cast: Conversion, Imputer: Conversion,
  MapValues: Lookup, PolynomialFeatures: Polynomial, projection: Projection, PCA: Projection,
  TruncatedSVD: Projection,
} satisfies Record<TransformationKind, (trace: Trace) => ReactNode>;

export function TransformationViewer(props: Props) {
  const { model, node, kind } = props;
  const step = useModelStep();
  const { captured, partial, rows } = traceSize(step);
  const { row, setRow } = useDebugRow(node, captured);
  const layout = inputLayout(model, node, step, row);
  const result = node.outputs?.[0];
  const output = result && step?.outputs[result.name];
  const View = views[kind];
  return (
    <section className="viewer transform" aria-label={viewerTitles[kind]}>
      <ModelHeader kind={kind} badge={node.op ?? kind} facts={[
        ['Node', node.name], ['Output', result?.name],
        ['Width', (output?.shape ?? result?.type?.shape)?.slice(1).join(' × ') || undefined],
      ]} />
      {step && <div className="model-debug tx-debug">
        <strong>Debug</strong>
        {captured > 1 && <select aria-label="Debug row" value={row} onChange={e => setRow(Number(e.target.value))}>
          {Array.from({ length: captured }, (_, i) => <option key={i} value={i}>Row {i + 1}</option>)}
        </select>}
        {partial && <span>Partial trace · {captured < rows && <>First {captured} of {rows} rows · </>}— means unavailable</span>}
        {step.warnings.map((warning, i) => <span role="alert" key={i}>{warning}</span>)}
      </div>}
      <div className="tx-content">
        <View {...props} {...layout} step={step} row={row} output={output} />
      </div>
    </section>
  );
}

function Scaler({ model, node, slots, step, row, output }: Trace) {
  const [sort, setSort] = useState('');
  const { rows, centered, scaled, range } = scalerRows(model, node, slots);
  const fields = rows.map(r => ({ ...r, value: cell(output, row, r.index) }));
  const magnitude = (v: Cell) => typeof v === 'number' && Number.isFinite(v) ? Math.abs(v) : 0;
  const metric = (r: typeof fields[number]) => step ? r.value : scaled ? r.scale : r.center;
  const limit = fields.reduce((max, r) => Math.max(max, magnitude(metric(r))), 0);
  if (sort === 'magnitude') fields.sort((a, b) => magnitude(metric(b)) - magnitude(metric(a)));
  if (sort === 'name') fields.sort((a, b) => a.name.localeCompare(b.name));
  const center = range ? 'Minimum' : node.op === 'RobustScaler' ? 'Center' : 'Mean';
  const scale = range ? 'Data range' : 'Scale';
  const quantity = step ? 'Output' : scaled ? scale : center;
  if ((!centered && !scaled) || (range && !(centered && scaled))) {
    return <p className="tx-empty">Scaler parameters unavailable.</p>;
  }
  const x = centered ? '(input − ' + center.toLowerCase() + ')' : 'input';
  return <>
    <div className="tx-formula">
      <code>output = {range ? `${x} / data range × ${fmt(range.max - range.min)} ${range.min < 0 ? '−' : '+'} ${Math.abs(range.min)}`
        : scaled ? x + ' / scale' : x}</code>
      {range && <span>Target [{range.min}, {range.max}] · Zero data range → {range.min}</span>}
      <span>{fields.length} features</span>
    </div>
    <Results items={fields} search={r => r.index + ' ' + r.name} controls={
      <select value={sort} aria-label="Sort features" onChange={e => setSort(e.target.value)}>
        <option value="">Feature order</option>
        <option value="name">Feature name</option>
        <option value="magnitude">{quantity} magnitude ↓</option>
      </select>
    }>{page => <table>
      <thead><tr><th>#</th><th>Feature</th>{step && <th>Input</th>}{centered && <th>{center}</th>}
        {scaled && <th>{scale}</th>}{step && <th>Output</th>}<th>{quantity} magnitude</th></tr></thead>
      <tbody>{page.map(r => {
        const value = metric(r);
        const signed = step || !scaled;
        const fraction = limit ? magnitude(value) / limit : 0;
        return <tr key={r.index}>
          <td>{r.index}</td><td>{r.name}</td>
          {step && <td><Value value={r.input} /></td>}
          {centered && <td><Value value={r.center} /></td>}
          {scaled && <td><Value value={r.scale} /></td>}
          {step && <td className="tx-highlight"><Value value={r.value} /></td>}
          <td><div className={'tx-meter' + (signed ? ' signed' : '')} title={fmt(value)}>
            <i className={Number(value) < 0 ? 'negative' : ''} style={{ width: fraction * (signed ? 50 : 100) + '%' }} />
          </div></td>
        </tr>;
      })}</tbody>
    </table>}</Results>
  </>;
}

function Encoder({ kind, model, node, slots, step, output, row }: Trace) {
  const groups = encoderGroups(model, node, slots);
  const oneHot = kind === 'OneHotEncoder';
  const [feature, setFeature] = useState(-1);
  const [activeOnly, setActiveOnly] = useState(false);
  if (!groups.length) return <p className="tx-empty">Category mappings are missing or inconsistent.</p>;
  const entries = groups.filter(g => feature < 0 || g.index === feature).flatMap(g => {
    const outputValues = Array.from({ length: g.count }, (_, j) => cell(output, row, g.base + j));
    const selected = categoryIndex(g.entries, g.input);
    return g.entries.map((entry, j) => {
      const value = entry.position === undefined ? undefined : cell(output, row, entry.position);
      const match = !!step && (oneHot && value !== undefined ? value === 1 : j === selected);
      return { ...entry, slot: j, group: g, match, value, outputValues };
    });
  });
  const matches = entries.filter(e => e.match);
  const byFeature = new Map(matches.map(e => [e.group.index, e]));
  return <>
    <div className="tx-tools tx-encoder">
      <select aria-label="Input feature" value={feature} onChange={e => setFeature(Number(e.target.value))}>
        <option value={-1}>All features ({groups.length})</option>
        {groups.map(g => <option key={g.index} value={g.index}>{g.name} ({g.entries.length})</option>)}
      </select>
      {step && <label><input type="checkbox" checked={activeOnly} onChange={e => setActiveOnly(e.target.checked)} />
        Matched only ({matches.length})</label>}
      <span>{entries.length} categories</span>
    </div>
    <div className="tx-blocks">
      {groups.filter(g => feature < 0 || feature === g.index).map(g => {
        const hit = byFeature.get(g.index);
        const values = oneHot ? [] : Array.from({ length: g.count }, (_, i) => cell(output, row, g.base + i));
        return <button key={g.index} aria-pressed={feature === g.index}
          onClick={() => setFeature(feature === g.index ? -1 : g.index)}>
          <b>{g.name}</b>
          {step && <span><Value value={g.input} /> → {oneHot
            ? hit ? hit.position === undefined ? 'Dropped' : 'Slot ' + hit.position
              : g.input === undefined ? '—' : 'No match'
            : <code>{values.map(fmt).join(', ')}</code>}</span>}
          {step && oneHot && hit?.position !== undefined && hit.value === undefined &&
            <small>Mapped from input · output unavailable</small>}
          {!step && <span>{oneHot ? g.count + ' indicators' : g.entries.length + ' categories'}</span>}
          {oneHot && <span className="tx-bits" aria-hidden="true">
            {slotWindow(g.entries, hit?.slot ?? 0, e => <i key={e.position ?? 'dropped'}
              className={e.position === undefined ? 'dropped' : hit?.position === e.position ? 'on' : ''} />)}
          </span>}
          {!oneHot && !!g.fallback.length && <small>Default {g.fallback.map(fmt).join(', ')}</small>}
        </button>;
      })}
    </div>
    <Results items={activeOnly && step ? matches : entries}
      search={e => [e.group.name, fmt(e.category), e.label, e.position, ...e.encoded].join(' ')}>
      {page => <table>
        <thead><tr><th>Feature</th><th>Category</th>
          {oneHot ? <><th>Slot</th><th>Output feature</th></> : <th>Encoded value</th>}
          {step && <th>Output</th>}</tr></thead>
        <tbody>{page.map(e => <tr key={e.group.index + '-' + e.slot} className={e.match ? 'tx-match' : ''}>
          <td>{e.group.name}</td><td><Value value={e.category} /></td>
          {oneHot ? <><td>{e.position ?? 'Dropped'}</td><td>{e.label ?? '—'}</td></>
            : <td><code>{e.encoded.map(fmt).join(', ')}</code></td>}
          {step && <td>{oneHot ? <Value value={e.value} /> : e.match ? e.outputValues.map(fmt).join(', ') : '—'}</td>}
        </tr>)}</tbody>
      </table>}
    </Results>
  </>;
}

// The searchable table reaches every slot. Keep the visual overview
// bounded even for very wide encoders and feature vectors.
function slotWindow<T>(items: T[], selected: number, render: (item: T) => ReactNode) {
  const start = Math.max(0, Math.min(selected - 60, items.length - 120));
  return <>{start > 0 && '…'}{items.slice(start, start + 120).map(render)}
    {start + 120 < items.length && '…'}</>;
}

function SlotMap({ node, kind, slots, inputGroups, step, output, row }: Trace) {
  const { outputs, dropped } = mapSlots(node, slots);
  const [selected, setSelected] = useState(0);
  const [input, setInput] = useState(-1);
  const [showDropped, setShowDropped] = useState(false);
  const take = kind === 'TakeSlots';
  const group = take ? undefined : inputGroups[input];
  const visible = group ? outputs.slice(group.start, group.start + group.count) : outputs;
  const picked = visible[selected - (group?.start ?? 0)] ?? visible[0];
  const destinations = new Map<SourceSlot, number>();
  if (take) {
    for (const o of outputs) {
      if (o.source && !destinations.has(o.source)) destinations.set(o.source, o.index);
    }
  }
  const inputSlot = (slot?: SourceSlot) => take ? slot?.index : slot?.column;
  const source = picked?.source;
  if (!outputs.length) return <p className="tx-empty">No slot mapping available.</p>;
  return <>
    {!take && <div className="tx-blocks" role="group" aria-label="Concat inputs">
      {inputGroups.map((g, i) => (
        <button key={i} type="button" aria-pressed={input === i}
          onClick={() => {
            setInput(input === i ? -1 : i);
            if (input !== i) setSelected(g.start);
          }}>
          <b>{g.name}</b>
          <span>{g.count} {g.count === 1 ? 'slot' : 'slots'}</span>
        </button>
      ))}
    </div>}
    <div className="tx-slots">
      {take && <div className="tx-section">Input slots · {slots.length}
        <span>{dropped.length} discarded</span></div>}
      {take && <div className="tx-strip">
        {slotWindow(slots, source?.index ?? 0, s => {
          const dest = destinations.get(s);
          return <button key={s.index} disabled={dest === undefined} aria-pressed={s === source}
            title={s.source + ' · ' + s.name} onClick={() => dest !== undefined && setSelected(dest)}>{s.index}</button>;
        })}
      </div>}
      {picked && <div className="tx-link">
        <div><small>{source ? source.source + ' [' + source.column + ']' : 'Unknown source'}</small>
          <b>{source?.name ?? '—'}</b>{step && <Value value={source?.value} />}</div>
        <span aria-hidden="true">→</span>
        <div><small>{node.outputs?.[0]?.name} [{picked.index}]</small>
          <b>{picked.name}</b>{step && <Value value={cell(output, row, picked.index)} />}</div>
      </div>}
      {take && <div className="tx-section">Output slots · {outputs.length}</div>}
      {take && <div className="tx-strip">
        {slotWindow(outputs, picked.index, o => <button key={o.index} aria-pressed={o === picked}
          title={o.name} onClick={() => setSelected(o.index)}>{o.index}</button>)}
      </div>}
    </div>
    <Results items={showDropped ? dropped.map(s => ({ index: -1, source: s, name: '' })) : visible}
      search={o => [o.index, o.name, o.source?.name, o.source?.source, inputSlot(o.source)].join(' ')}
      controls={!!dropped.length && <label><input type="checkbox" checked={showDropped}
        onChange={e => setShowDropped(e.target.checked)} /> Discarded only</label>}>
      {page => <table>
        <thead><tr><th>Input slot</th><th>Source</th><th>Feature</th><th>Output slot</th>
          {step && <th>Value</th>}</tr></thead>
        <tbody>{page.map(o => <tr key={showDropped ? o.source?.index : o.index} className={o === picked ? 'tx-match' : ''}>
          <td>{inputSlot(o.source) ?? '—'}</td><td>{o.source?.source ?? '—'}</td>
          <td>{o.source?.name ?? '—'}{o.name && o.name !== o.source?.name && <> → {o.name}</>}</td>
          <td>{showDropped ? 'Discarded' : <button aria-pressed={o === picked}
            onClick={() => setSelected(o.index)}>{o.index}</button>}</td>
          {step && <td><Value value={showDropped ? o.source?.value : cell(output, row, o.index)} /></td>}
        </tr>)}</tbody>
      </table>}
    </Results>
  </>;
}

function Derivation({ model, node, step, output, row }: Trace) {
  const attr = node.attributes?.find(a => a.name === 'expr');
  const expr = attr && exprTree(attr);
  const [column, setColumn] = useState(0);
  const [collapsed, setCollapsed] = useState<Set<Expression>>(new Set());
  if (!expr) return <p className="tx-empty">No expression available.</p>;
  const result = node.outputs?.[0];
  const width = output?.shape[1] ?? result?.type?.shape?.[1] ?? 1;
  const index = column < width ? column : 0;

  function branch(part: Expression, root = false): ReactNode {
    const args = part.apply?.arguments ?? [];
    const label = part.apply ? part.apply.function?.split('.').pop() ?? '?' : formatExpr(part);
    const open = !collapsed.has(part);
    function toggle() {
      const next = new Set(collapsed);
      if (open) next.add(part);
      else next.delete(part);
      setCollapsed(next);
    }
    const name = part.ref?.value;
    const input = name && step?.inputs[name];
    // A field reference reads its column of the value; a whole value is read
    // per column when it is the first input.
    const value = !step ? undefined : root ? cell(output, row, index)
      : part.ref?.field ? refCell(model, step, part.ref, row)
      : input ? cell(input, row, name === node.inputs?.[0]?.name?.value ? index : 0)
      : part.apply ? expressionValue(part, step, row, index, model) : undefined;
    return <>
      <div className={'tx-term' + (root ? ' tx-result' : '')}>
        <small>{root ? 'Output' : part.apply ? 'Function' : part.ref ? 'Input' : 'Constant'}</small>
        {args.length ? <button aria-expanded={open} onClick={toggle}>
          <span aria-hidden="true">{open ? '▾' : '▸'} </span><b>{label}</b>
        </button> : <b>{label}</b>}
        {step && (root || !part.literal) && <span>
          {!root && part.apply && <small>Calculated </small>}<Value value={value} />
        </span>}
      </div>
      {open && !!args.length && <ul>{args.map((arg, i) => <li key={i}>{branch(arg)}</li>)}</ul>}
    </>;
  }
  return <>
    <div className="tx-formula">
      <code><b>{result?.name}</b> = {formatExpr(expr)}</code>
      {step && width > 1 && <label>Column <input type="number" min={1} max={width} value={index + 1}
        onChange={e => setColumn(Math.max(0, Math.min(width - 1, Number(e.target.value) - 1)))} /></label>}
    </div>
    <ul className="tx-tree" aria-label="Expression tree"><li>{branch(expr, true)}</li></ul>
  </>;
}
