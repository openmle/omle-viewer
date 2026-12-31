import { useState } from 'react';
import type { Node, Tree, TreeEnsembleExplain, TreeExplainItem } from '@openmle/omle';
import { display } from '../../../calculation.ts';
import { splitCondition } from '../../shared/treeSplit.ts';
import { BreakdownHeader, ExplanationList, Metric, TreeRow } from './ExplanationParts.tsx';

function TreeItem({ item, tree, names, defaultOpen }: {
  item: TreeExplainItem; tree?: Tree; names: string[]; defaultOpen: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const leaf = '[' + item.leafValue.map(display).join(', ') + ']';
  return <TreeRow index={item.treeIndex} open={open} onToggle={() => setOpen(!open)} splits={item.path.length}
    summary={<>Leaf <b title={item.leafValue.join(', ')}>{leaf}</b>{item.weight !== 1 && ' × ' + display(item.weight)}</>}>
    <div className="trace-steps">
      {item.path.map(step => {
        const close = step.value !== step.threshold && display(step.value) === display(step.threshold);
        const format = close ? String : display;
        return <div key={step.nodeIndex}>
          <small>#{step.nodeIndex}</small>
          <span>{names[step.featureIndex] ?? step.featureName}{' '}
            <code>{splitCondition(tree, step.nodeIndex, step.threshold, step.op, format)}</code>
            {' '}<code title={String(step.value)}>(value {format(step.value)})</code>
          </span>
          <b className={step.goLeft ? 'trace-left' : 'trace-right'}>{step.goLeft ? '← Left' : 'Right →'}</b>
        </div>;
      })}
      {!item.path.length && <div>Root is a leaf.</div>}
    </div>
  </TreeRow>;
}

export function TreeEnsembleView({ explain, node, names }: {
  node: Node; explain: TreeEnsembleExplain; names: string[];
}) {
  const { trees, aggregation, baseScore, classScores } = explain;
  return <>
    <BreakdownHeader title="Tree paths">
      {node.tree_ensemble && <span>{aggregation.toLowerCase().replace(/_/g, ' ')} · {trees.length} {trees.length === 1 ? 'tree' : 'trees'}</span>}
    </BreakdownHeader>
    {node.tree_ensemble && <div className="calc-metrics">
      {baseScore != null && <Metric label="Base" value={baseScore} />}
      {classScores.map((s, i) => <Metric key={i} label={classScores.length > 1 ? 'Class ' + i : 'Score'} value={s} />)}
    </div>}
    <ExplanationList items={trees} label="trees">
      {item => <TreeItem key={item.treeIndex} item={item} names={names}
        tree={node.tree_ensemble?.trees?.[item.treeIndex] ?? node.tree} defaultOpen={trees.length === 1} />}
    </ExplanationList>
  </>;
}
