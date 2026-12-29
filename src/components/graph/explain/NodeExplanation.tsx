import { useMemo, useState } from 'react';
import type { Node, StepSnapshot } from '@openmle/omle';
import { useApp } from '../../../App.tsx';
import { display, type OutputCalculation } from '../../../calculation.ts';
import { viewerKind } from '../../../modelViewer.ts';
import { rowExplanation } from '../../../modelExplanation.ts';
import { explainOutputs } from '../../../outputExplanation.ts';
import { traceSize } from '../../../transformations.ts';
import { useDebugRow } from '../../views/useDebugRow.ts';
import { findNodeAtPath } from '../layout.ts';
import { IsolationForestView } from './IsolationForestView.tsx';
import { TreeEnsembleView } from './TreeEnsembleView.tsx';
import { LinearView } from './LinearView.tsx';
import { NaiveBayesView } from './NaiveBayesView.tsx';
import { ClusteringView } from './ClusteringView.tsx';
import './NodeExplanation.css';

function Calculations({ entries }: { entries: OutputCalculation[] }) {
  const [all, setAll] = useState(false);
  const visible = all ? entries : entries.slice(0, 5);
  return <>
    <ol className="calc-list">
      {visible.map(({ name, value, feature, formula, terms }) => <li key={name}>
        <div className="calc-name"><code>{name}</code>{feature && <span>{feature}</span>}</div>
        <div className="calc-line">
          <span>{formula}</span>
          <b title={value === undefined ? 'Not captured' : String(value)}>→ {display(value)}</b>
        </div>
        {!!terms?.length && <details>
          <summary>Calculated details ({terms.length})</summary>
          <div>{terms.map((term, i) => <code key={i}>{term}</code>)}</div>
        </details>}
      </li>)}
    </ol>
    {entries.length > 5 && <button className="calc-more" aria-expanded={all} onClick={() => setAll(!all)}>
      {all ? 'Show fewer calculations' : 'Show all ' + entries.length + ' calculations'}
    </button>}
  </>;
}

export function NodeExplanation({ node, step, scope }: { node: Node; step: StepSnapshot; scope?: string[] }) {
  const { state: { model } } = useApp();
  const { captured, rows, partial } = traceSize(step);
  const { row, setRow } = useDebugRow(node, captured);
  const { entries, explain } = useMemo(() => {
    if (!model) return { entries: [] };
    const parent = scope?.length
      ? findNodeAtPath(model.nodes ?? [], scope.slice(0, -1), scope[scope.length - 1])?.composite : null;
    const scoped = parent ? { ...model, nodes: parent.nodes } : model;
    const explain = rowExplanation(scoped, node, step, row);
    const entries = explainOutputs(scoped, node, { ...step, explain }, row);
    return { entries, explain };
  }, [model, node, scope, step, row]);

  return <div className="node-explanation">
    <div className="calc-header">
      <span>Calculation → recorded output</span>
      {captured > 1 && <select aria-label="Explanation row" value={row} onChange={e => setRow(Number(e.target.value))}>
        {Array.from({ length: captured }, (_, i) => <option key={i} value={i}>Row {i + 1}</option>)}
      </select>}
    </div>
    {partial && <div className="calc-note">Partial trace · {rows > captured && 'First ' + captured + ' of ' + rows + ' rows · '}— means unavailable</div>}
    {!entries.length && <div className="calc-note">No output was recorded for this step.</div>}
    <Calculations entries={entries} />
    {step.explain && !explain && <div className="calc-note">The full calculation requires a complete input row.</div>}
    {node.anomaly_detection?.isolation_forest && <IsolationForestView node={node} step={step} scope={scope} />}
    {explain?.type === 'tree_ensemble' && <TreeEnsembleView node={node} explain={explain} />}
    {explain?.type === 'linear' && <LinearView explain={explain} projection={viewerKind(node) === 'projection'} />}
    {explain?.type === 'naive_bayes' && <NaiveBayesView explain={explain} />}
    {explain?.type === 'clustering' && <ClusteringView explain={explain} />}
  </div>;
}
