import { useState } from 'react';
import type { Node, StepSnapshot } from '@openmle/omle';
import { EULER_GAMMA, type IsolationPath } from '../../../anomalyDetection.ts';
import { modelEntry } from '../../../modelViewer.ts';
import { useApp } from '../../../App.tsx';
import { BreakdownHeader, ExplanationList, TreeRow } from './ExplanationParts.tsx';
import { useDetectorTrace } from '../../views/useDebugRow.ts';
import './IsolationForestView.css';

const fmt = (value: number) => String(Number(value.toPrecision(6)));

export function IsolationSteps({ path, names }: { path: IsolationPath; names: string[] }) {
  return <div className="trace-steps">
    {path.splits.map(({ nodeIndex, feature, value, threshold, left }) => {
      const name = names[feature] ?? 'f' + feature;
      const symbol = left ? '≤' : '>';
      // Preserve distinctions that would disappear at display precision.
      const close = value !== threshold && fmt(value) === fmt(threshold);
      return <div key={nodeIndex} title={name + ' ' + value + ' ' + symbol + ' ' + threshold}>
        <small>#{nodeIndex}</small>
        <span>{name} <code>{close ? value : fmt(value)} {symbol} {close ? threshold : fmt(threshold)}</code></span>
        <b className={left ? 'trace-left' : 'trace-right'}>{left ? '← Left' : 'Right →'}</b>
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

export function IsolationForestView({ node, step, scope = [], names }: {
  node: Node; step: StepSnapshot; scope?: string[]; names: string[];
}) {
  const { state, dispatch } = useApp();
  const { navHistory, navCursor } = state;
  const { trace, index, select } = useDetectorTrace(node, step);
  const [sort, setSort] = useState('order');
  const [collapsed, setCollapsed] = useState<number | null>(null);
  const view = navHistory[navCursor].view;
  const viewing = view.kind === 'anomaly_detection' && view.nodeName === node.name &&
    view.compositePath.join('\0') === scope.join('\0');
  const items = trace?.paths.map((path, i) => ({ path, i })) ?? [];
  if (sort !== 'order') items.sort((a, b) => {
    if (!a.path || !b.path) return Number(!!b.path) - Number(!!a.path);
    return (a.path.length - b.path.length) * (sort === 'short' ? 1 : -1);
  });
  return <>
    <BreakdownHeader title="Tree paths">
      {trace && <select value={sort} aria-label="Order isolation trees" onChange={e => setSort(e.target.value)}>
        <option value="order">Tree order</option>
        <option value="short">Shortest paths first</option>
        <option value="long">Longest paths first</option>
      </select>}
    </BreakdownHeader>
    {!trace ? <p className="iso-note">A complete numeric input row is needed to trace this forest.</p> : <>
      <IsolationSummary trace={trace} />
      <ExplanationList items={items} label="trees" pinned={items.find(item => item.i === index)}>
        {({ path, i }) => {
          const open = i === index && collapsed !== i;
          return <TreeRow key={i} index={i} open={open} splits={path?.splits.length}
            summary={path ? <>Length <b title={String(path.length)}>{fmt(path.length)}</b></> : 'Path unavailable'}
            onToggle={() => {
              setCollapsed(open ? i : null);
              select(i);
            }}>
            {path && <IsolationSteps path={path} names={names} />}
            {!viewing && <button className="iso-open" onClick={() => {
              const entry = modelEntry(node, scope);
              if (entry) dispatch({ type: 'NAV_PUSH', entry });
            }}>View tree #{i} →</button>}
          </TreeRow>;
        }}
      </ExplanationList>
    </>}
  </>;
}
