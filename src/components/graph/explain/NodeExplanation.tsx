import { useMemo } from 'react';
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
import { resolveFeatureContext } from '../../featureContext.ts';
import { FeatureBreakdown } from './FeatureBreakdown.tsx';
import { BreakdownHeader, ExplanationList } from './ExplanationParts.tsx';
import { ClusteringView } from './ClusteringView.tsx';
import './NodeExplanation.css';

function Calculations({ entries }: { entries: OutputCalculation[] }) {
  return <ExplanationList items={entries} label="calculations">
    {({ name, value, feature, formula, terms }) => <li key={name}>
      <div className="calc-name"><code>{name}</code>{feature && <span>{feature}</span>}</div>
      <div className="calc-line">
        <span>{formula}</span>
        <b title={value === undefined ? 'Not captured' : String(value)}>→ {display(value)}</b>
      </div>
      {!!terms?.length && <details>
        <summary>Calculated details ({terms.length})</summary>
        <div>{terms.map((term, i) => <code key={i}>{term}</code>)}</div>
      </details>}
    </li>}
  </ExplanationList>;
}

export function NodeExplanation({ node, step, scope }: { node: Node; step: StepSnapshot; scope?: string[] }) {
  const { state: { model } } = useApp();
  const { captured, rows, partial } = traceSize(step);
  const { row, setRow } = useDebugRow(node, captured);
  const { entries, explain, names } = useMemo(() => {
    if (!model) return { entries: [], names: [] };
    const parent = scope?.length
      ? findNodeAtPath(model.nodes ?? [], scope.slice(0, -1), scope[scope.length - 1])?.composite : null;
    const scoped = parent ? { ...model, nodes: parent.nodes } : model;
    const explain = rowExplanation(scoped, node, step, row);
    const entries = explainOutputs(scoped, node, { ...step, explain }, row);
    const names = explain || node.anomaly_detection?.isolation_forest ? resolveFeatureContext(scoped, node).names : [];
    return { entries, explain, names };
  }, [model, node, scope, step, row]);

  return <div className="node-explanation">
    <BreakdownHeader title="Calculation → recorded output">
      {captured > 1 && <select aria-label="Explanation row" value={row} onChange={e => setRow(Number(e.target.value))}>
        {Array.from({ length: captured }, (_, i) => <option key={i} value={i}>Row {i + 1}</option>)}
      </select>}
    </BreakdownHeader>
    {partial && <div className="calc-note">Partial trace · {rows > captured && 'First ' + captured + ' of ' + rows + ' rows · '}— means unavailable</div>}
    {!entries.length && <div className="calc-note">No output was recorded for this step.</div>}
    <Calculations entries={entries} />
    {step.explain && !explain && <div className="calc-note">The full calculation requires a complete input row.</div>}
    {node.anomaly_detection?.isolation_forest && <IsolationForestView node={node} step={step} scope={scope} names={names} />}
    {explain?.type === 'tree_ensemble' && <TreeEnsembleView node={node} explain={explain} names={names} />}
    {(explain?.type === 'linear' || explain?.type === 'naive_bayes') &&
      <FeatureBreakdown explain={explain} names={names} projection={viewerKind(node) === 'projection'} />}
    {explain?.type === 'clustering' && <ClusteringView explain={explain} node={node} step={step} row={row} />}
  </div>;
}
