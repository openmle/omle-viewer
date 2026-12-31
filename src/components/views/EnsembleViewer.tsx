import { SplitChart } from './charts/RankCharts.tsx';
import { splitCondition, splitFeature } from '../shared/treeSplit.ts';
import { ModelHeader } from './ModelHeader.tsx';
import { formatNumber as fmtNum } from '../shared/formatNumber.ts';
// Ensemble viewer — lists every tree in a TreeEnsemble with key stats.
// Select a row to open the individual TreeViewer.

import { useState } from 'react';
import { Results, Value } from './ViewerControls.tsx';
import type { TreeEnsemble, Tree } from '@openmle/omle';
import { tensorToData } from '@openmle/omle';
import { useModelStep } from './useModelStep.ts';
import { useApp } from '../../App.tsx';
import { tvTensor, tvFloats } from '../shared/tensorValue.ts';

interface Props {
  nodeName: string;
  compositePath: string[];
  ensemble: TreeEnsemble;
  featureNames?: string[];
  inputLabel?: string | null;
}

export function EnsembleViewer({ nodeName, compositePath, ensemble, featureNames = [], inputLabel }: Props) {
  const { dispatch, state } = useApp();
  const trees = ensemble.trees ?? [];
  const step = useModelStep();
  const explain = step?.explain?.type === 'tree_ensemble' ? step.explain : null;

  const [sort, setSort] = useState('');
  const weights = tvFloats(ensemble.tree_weights, state.model);
  const paths = new Map(explain?.trees.map(item => [item.treeIndex, item]));

  const drillInto = (treeIndex: number) => {
    const tree = trees[treeIndex];
    dispatch({
      type: 'NAV_PUSH',
      entry: {
        view: { kind: 'tree', nodeName, compositePath, treeIndex },
        label: `Tree #${treeIndex}${tree ? ` (${treeNodeCount(tree)} nodes)` : ''}`,
      },
    });
  };

  const baseScoresT = tvTensor(ensemble.base_scores, state.model);
  const baseScores = baseScoresT
    ? Array.from(tensorToData(baseScoresT).data as ArrayLike<number>).map(Number)
    : null;
  const baseScoreLabel = baseScores && baseScores.length > 0
    ? baseScores.map(fmtNum).join(', ')
    : null;

  const propsBar: [string, string][] = [
    ['Task',        ensemble.task_type   ?? '—'],
    ['Aggregation', ensemble.aggregation ?? '—'],
    ['Trees',       String(trees.length)],
    ['Post-transform', ensemble.post_transform ?? '—'],
    ['Features',    featureNames.length > 0 ? String(featureNames.length) : '—'],
    ...(baseScoreLabel != null ? [['Base score', baseScoreLabel] as [string, string]] : []),
    ...(inputLabel ? [['Input', inputLabel] as [string, string]] : []),
  ];

  const rows = trees.map((tree, index) => ({
    index, nodes: treeNodeCount(tree), root: rootSplitLabel(tree, featureNames, state.model), path: paths.get(index),
  }));
  if (sort === 'size') rows.sort((a, b) => b.nodes - a.nodes);
  if (sort === 'root') rows.sort((a, b) => a.root.localeCompare(b.root));

  return <section className="viewer" aria-label="Tree ensemble">
    <ModelHeader kind="tree_ensemble"
      chart={trees.length > 0 && <SplitChart trees={trees} names={featureNames} />} facts={propsBar} />
    <div className="tx-content">
      {trees.length ? <Results items={rows} label="Search trees by number or root split" search={r => '#' + r.index + ' ' + r.root}
        controls={<select aria-label="Sort trees" value={sort} onChange={e => setSort(e.target.value)}>
          <option value="">Model order</option>
          <option value="size">Most nodes</option>
          <option value="root">Root split</option>
        </select>}>
        {page => <table aria-label="Trees">
          <thead><tr><th>Tree</th><th>Nodes</th>{weights && <th>Weight</th>}<th>Root split</th>
            {explain && <><th>Leaf value</th><th>Decision path</th></>}<th aria-label="Open tree" />
          </tr></thead>
          <tbody>{page.map(({ index, nodes, root, path }) => (
            <tr className="ensemble-row" key={index} onClick={() => drillInto(index)}>
              <td><button className="tree-link" aria-label={'Inspect tree #' + index}>#{index}</button></td>
              <td>{nodes}</td>
              {weights && <td><Value value={weights[index]} /></td>}
              <td className="feature-cell"><code>{root}</code></td>
              {explain && <>
                <td className="tx-highlight"><code>{path?.leafValue.map(fmtNum).join(', ') || '—'}</code></td>
                <td><div className="tree-path">{path?.path.map((step, j) => {
                  const name = featureNames[step.featureIndex] ?? step.featureName;
                  const label = name + ' ' + splitCondition(trees[index], step.nodeIndex, step.threshold, step.op);
                  return <code key={j} title={label + ' · input ' + fmtNum(step.value)}>
                    f{step.featureIndex}{step.goLeft ? '←' : '→'}
                  </code>;
                })}{!path?.path.length && '—'}</div></td>
              </>}
              <td className="model-index" aria-hidden="true">→</td>
            </tr>
          ))}</tbody>
        </table>}
      </Results> : <p className="tx-empty">This ensemble contains no trees.</p>}
    </div>
  </section>;
}

function treeNodeCount(tree: Tree): number {
  return tree.num_nodes ?? tree.node_kind?.length ?? 0;
}

function rootSplitLabel(tree: Tree, featureNames: string[], model: import('@openmle/omle').OMLEModel | null): string {
  if (!tree.node_kind || tree.node_kind[0] === 'LEAF') return 'leaf';
  const split = tvTensor(tree.split_threshold, model);
  const threshold = split ? (tensorToData(split).data as Float64Array)[0] : undefined;
  return splitFeature(tree, 0, featureNames) + ' ' + splitCondition(tree, 0, threshold);
}
