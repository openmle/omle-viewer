import { useState } from 'react';
import type { Node, StepSnapshot } from '@openmle/omle';
import { EULER_GAMMA, type IsolationPath } from '../../../anomalyDetection.ts';
import { modelEntry } from '../../../modelViewer.ts';
import { useApp } from '../../../App.tsx';
import { resolveFeatureContext } from '../../featureContext.ts';
import { useDetectorTrace } from '../../views/useDebugRow.ts';
import { findNodeAtPath } from '../layout.ts';
import './IsolationForestView.css';

const fmt = (value: number) => String(Number(value.toPrecision(6)));

export function IsolationSteps({ path, names }: { path: IsolationPath; names: string[] }) {
  return <div className="iso-steps">
    {path.splits.map(({ nodeIndex, feature, value, threshold, left }) => {
      const name = names[feature] ?? 'f' + feature;
      const symbol = left ? '≤' : '>';
      // Preserve distinctions that would disappear at display precision.
      const close = value !== threshold && fmt(value) === fmt(threshold);
      return <div key={nodeIndex} title={name + ' ' + value + ' ' + symbol + ' ' + threshold}>
        <small>#{nodeIndex}</small>
        <span>{name} <code>{close ? value : fmt(value)} {symbol} {close ? threshold : fmt(threshold)}</code></span>
        <b className={left ? 'iso-left' : 'iso-right'}>{left ? '← Left' : 'Right →'}</b>
      </div>;
    })}
    <div className="iso-leaf">
      <span>Leaf #{path.leaf} · {path.splits.length} {path.splits.length === 1 ? 'split' : 'splits'} +{' '}
        {fmt(path.length - path.splits.length)} adjustment = <b title={String(path.length)}>{fmt(path.length)}</b></span>
    </div>
  </div>;
}

type Trace = NonNullable<ReturnType<typeof useDetectorTrace>['trace']>;
export function IsolationSummary({ trace, showCalculation = false }: { trace: Trace; showCalculation?: boolean }) {
  if (!trace.summary) return <div className="iso-note">Cannot calculate the full score. Check tree data and max samples.</div>;
  const { total, mean, maxSamples: n, reference, score, offset, decision } = trace.summary;
  const count = trace.paths.length;
  return <details className="iso-summary">
    <summary>Mean adjusted path <b>{fmt(mean)}</b> · {count} {count === 1 ? 'tree' : 'trees'}</summary>
    <div>
      <span>Each path includes the split count plus an adjustment for samples sharing the leaf.</span>
      <strong>Total adjusted length ÷ tree count</strong>
      <code><span title={String(total)}>{Number(total.toPrecision(9))}</span> ÷ {count} ≈ <b title={String(mean)}>{fmt(mean)}</b></code>
      <strong>Reference length · n = {n} (max_samples)</strong>
      {n === 2 ? <span>Two samples need one split, so <b>c(2) = 1</b>.</span> : <>
        <code>c(n) = 2(ln(n−1) + γ) − 2(n−1)/n</code>
        <code>c({n}) ≈ 2 × (ln({n - 1}) + {fmt(EULER_GAMMA)}){' '}
          <span>− {2 * (n - 1)} / {n} ≈ <b title={String(reference)}>{fmt(reference)}</b></span></code>
        <span className="iso-hint">ln is the natural logarithm. γ is Euler’s constant.</span>
      </>}
      {showCalculation && <>
        <span>Score = −2<sup>−mean / reference</sup> = <b title={String(score)}>{fmt(score)}</b></span>
        <span>Decision = score − ({fmt(offset)}) = <b title={String(decision)}>{fmt(decision)}</b></span>
        <span>{decision < 0 ? 'Decision < 0 → Outlier (−1)' : 'Decision ≥ 0 → Inlier (+1)'}</span>
      </>}
    </div>
  </details>;
}

export function IsolationForestView({ node, step, scope = [] }: { node: Node; step: StepSnapshot; scope?: string[] }) {
  const { state, dispatch } = useApp();
  const { model, navHistory, navCursor } = state;
  const { trace, index, select } = useDetectorTrace(node, step);
  const [sort, setSort] = useState('order');
  const [collapsed, setCollapsed] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const parent = scope.length && model
    ? findNodeAtPath(model.nodes ?? [], scope.slice(0, -1), scope[scope.length - 1])?.composite : null;
  const names = model ? resolveFeatureContext(parent ? { ...model, nodes: parent.nodes } : model, node).names : [];
  const view = navHistory[navCursor].view;
  const viewing = view.kind === 'anomaly_detection' && view.nodeName === node.name &&
    view.compositePath.join('\0') === scope.join('\0');
  const items = trace?.paths.map((path, i) => ({ path, i })) ?? [];
  if (sort !== 'order') items.sort((a, b) => {
    if (!a.path || !b.path) return Number(!!b.path) - Number(!!a.path);
    return (a.path.length - b.path.length) * (sort === 'short' ? 1 : -1);
  });
  const visible = all ? items : items.slice(0, 8);
  // Keep the diagram's current tree visible even when the list is collapsed.
  const current = items.find(item => item.i === index);
  if (current && !visible.includes(current)) visible.push(current);

  return <div className="iso-explain">
    <div className="iso-tools">
      <strong>Tree paths</strong>
      {trace && <select value={sort} aria-label="Order isolation trees" onChange={e => setSort(e.target.value)}>
        <option value="order">Tree order</option>
        <option value="short">Shortest paths first</option>
        <option value="long">Longest paths first</option>
      </select>}
    </div>
    {!trace ? <p className="iso-note">A complete numeric input row is needed to trace this forest.</p> : <>
      <IsolationSummary trace={trace} />
      {visible.map(({ path, i }) => {
        const open = i === index && collapsed !== i;
        return <div key={i} className="iso-item">
          <button className="iso-toggle" aria-expanded={open} onClick={() => {
            setCollapsed(open ? i : null);
            select(i);
          }}>
            <span>{open ? '▾' : '▸'} Tree #{i}</span>
            {path ? <><span>Length <b title="Adjusted path length">{fmt(path.length)}</b></span>
              <small>{path.splits.length} splits</small></> : 'Path unavailable'}
          </button>
          {open && <>
            {path && <IsolationSteps path={path} names={names} />}
            {!viewing && <button className="iso-open" onClick={() => {
              const entry = modelEntry(node, scope);
              if (entry) dispatch({ type: 'NAV_PUSH', entry });
            }}>View tree #{i} →</button>}
          </>}
        </div>;
      })}
      {items.length > 8 && <button className="iso-more" onClick={() => setAll(!all)}>
        {all ? 'Show fewer trees' : 'Show all ' + items.length + ' trees'}
      </button>}
    </>}
  </div>;
}
