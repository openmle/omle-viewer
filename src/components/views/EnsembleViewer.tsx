import { SplitChart } from './charts/RankCharts.tsx';
import { splitCondition, splitFeature } from '../shared/treeSplit.ts';
import { ModelHeader } from './ModelHeader.tsx';
import { formatNumber as fmtNum } from '../shared/formatNumber.ts';
// Ensemble viewer — lists every tree in a TreeEnsemble with key stats.
// Select a row to open the individual TreeViewer.

import React from 'react';
import type { TreeEnsemble, Tree } from '@openmle/omle';
import { tensorToData } from '@openmle/omle';
import { useModelStep } from './useModelStep.ts';
import { useApp } from '../../App.tsx';
import { tvTensor } from '../shared/tensorValue.ts';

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

  // base_scores is a TensorValue with one entry per output column, not a
  // Scalar. It was read as `base_score`, a field omle.proto does not carry, so
  // the row silently never rendered.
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
    ['Features',    featureNames.length > 0 ? String(featureNames.length) : '—'],
    ...(baseScoreLabel != null ? [['Base score', baseScoreLabel] as [string, string]] : []),
    ...(inputLabel ? [['Input', inputLabel] as [string, string]] : []),
  ];

  return (
    <div style={styles.root}>
      <ModelHeader kind="tree_ensemble"
        chart={trees.length > 0 && <SplitChart trees={trees} names={featureNames} />} facts={propsBar} />

      <div style={styles.list}>
        <div style={{ minWidth: explain ? 590 : 300 }}>
          <div style={styles.colHeader}>
            <span style={{ ...styles.col, ...styles.colIdx }}>#</span>
            <span style={{ ...styles.col, ...styles.colNodes }}>Nodes</span>
            <span style={{ ...styles.col, ...styles.colRoot }}>Root split</span>
            {explain && <>
              <span style={{ ...styles.col, ...styles.colLeaf }}>Leaf value</span>
              <span style={{ ...styles.col, ...styles.colPath }}>Decision path</span>
            </>}
            <span style={styles.colArrow} />
          </div>
          {trees.map((tree, i) => (
            <TreeRow
              key={i}
              index={i}
              tree={tree}
              featureNames={featureNames}
              model={state.model}
              explainItem={paths.get(i) ?? null}
              showPath={!!explain}
              onOpen={() => drillInto(i)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Tree row ──────────────────────────────────────────────────────────────────

interface TreeRowProps {
  index: number;
  tree: Tree;
  featureNames: string[];
  model: import('@openmle/omle').OMLEModel | null;
  explainItem: import('@openmle/omle').TreeExplainItem | null;
  showPath: boolean;
  onOpen: () => void;
}

function TreeRow({ index, tree, featureNames, model, explainItem, showPath, onOpen }: TreeRowProps) {
  const nodeCount = treeNodeCount(tree);
  const rootSplit = rootSplitLabel(tree, featureNames, model);

  const leaf = explainItem?.leafValue.map(fmtNum).join(', ') || '—';
  return (
    <button
      type="button"
      className="ensemble-row"
      style={styles.row}
      onClick={onOpen}
      title={`Inspect tree #${index}`}
    >
      <span style={{ ...styles.col, ...styles.colIdx, color: 'var(--t-text4)' }}>{index}</span>
      <span style={{ ...styles.col, ...styles.colNodes, color: 'var(--t-text4)' }}>{nodeCount}</span>
      <span title={rootSplit} style={{ ...styles.col, ...styles.colRoot, color: 'var(--t-text3)', fontFamily: 'monospace', fontSize: 11 }}>
        {rootSplit}
      </span>
      {showPath && <span title={leaf} style={{ ...styles.col, ...styles.colLeaf, color: 'var(--t-tree-leaf)', fontFamily: 'monospace', fontSize: 11 }}>
        {leaf}
      </span>}
      {showPath && (
        <span style={{ ...styles.col, ...styles.colPath }}>
          {explainItem
            ? <PathChips path={explainItem.path} />
            : <span style={{ color: 'var(--t-muted)', fontSize: 10 }}>—</span>
          }
        </span>
      )}
      <span aria-hidden="true" style={styles.colArrow}>→</span>
    </button>
  );
}

function PathChips({ path }: { path: import('@openmle/omle').TreePathStep[] }) {
  return (
    <span style={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
      {path.map((step, i) => (
        <span
          key={i}
          style={{
            fontSize: 9,
            padding: '1px 4px',
            borderRadius: 3,
            background: step.goLeft ? 'var(--t-ok-bg)' : 'var(--t-err-bg)',
            border: `1px solid ${step.goLeft ? 'var(--t-edge-out)' : 'var(--t-err)'}`,
            color: step.goLeft ? 'var(--t-edge-out)' : 'var(--t-err)',
            fontFamily: 'monospace',
          }}
        >
          f{step.featureIndex}{step.goLeft ? '←' : '→'}
        </span>
      ))}
    </span>
  );
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function treeNodeCount(tree: Tree): number {
  return tree.num_nodes ?? tree.node_kind?.length ?? 0;
}

function rootSplitLabel(tree: Tree, featureNames: string[], model: import('@openmle/omle').OMLEModel | null): string {
  if (!tree.node_kind || tree.node_kind[0] === 'LEAF') return 'leaf';
  const split = tvTensor(tree.split_threshold, model);
  const threshold = split ? (tensorToData(split).data as Float64Array)[0] : undefined;
  return splitFeature(tree, 0, featureNames) + ' ' + splitCondition(tree, 0, threshold);
}

// ── Styles ────────────────────────────────────────────────────────────────────

const styles: Record<string, React.CSSProperties> = {
  root: {
    display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden',
    background: 'var(--t-canvas)', fontFamily: '"Inter", "Segoe UI", system-ui, sans-serif',
  },


  colHeader: {
    display: 'flex', alignItems: 'center',
    padding: '7px 16px', position: 'sticky', top: 0, background: 'var(--t-surface)',
    borderBottom: '1px solid var(--t-line)',
    fontSize: 10, fontWeight: 700, color: 'var(--t-muted)', letterSpacing: '0.06em',
    flexShrink: 0,
  },
  colArrow: { width: 22, textAlign: 'right', color: 'var(--t-accent)' },
  list: { flex: 1, overflow: 'auto' },
  row: {
    display: 'flex', alignItems: 'center',
    padding: '7px 16px', border: 'none', width: '100%', textAlign: 'left', font: 'inherit',
    borderBottom: '1px solid var(--t-line)',
    cursor: 'pointer',
    transition: 'background 0.1s',
  },
  col: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12 },
  colIdx:   { width: 36, flexShrink: 0 },
  colNodes: { width: 60, flexShrink: 0 },
  colRoot:  { flex: 1, minWidth: 120, paddingRight: 10 },
  colLeaf:  { width: 130, flexShrink: 0 },
  colPath:  { width: 180, flexShrink: 0 },
};
