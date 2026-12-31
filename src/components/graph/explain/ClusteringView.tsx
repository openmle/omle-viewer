import type { ClusteringExplain, Node, StepSnapshot } from '@openmle/omle';
import { display } from '../../../calculation.ts';
import { cell } from '../../../transformations.ts';
import { BreakdownHeader, ExplanationList, ValueBar } from './ExplanationParts.tsx';

export function ClusteringView({ explain, node, step, row }: {
  explain: ClusteringExplain; node: Node; step: StepSnapshot; row: number;
}) {
  const [label, scores] = node.outputs ?? [];
  const selected = label && cell(step.outputs[label.name], row);
  const mixture = explain.variant === 'gmm';
  // Mixture assignment uses posterior probability, not distance to the mean.
  const values = explain.distances.map(({ centroidIndex, distance }) => {
    const recorded = scores && cell(step.outputs[scores.name], row, centroidIndex);
    return { index: centroidIndex, distance, recorded };
  });
  const posterior = mixture && values.every(v => typeof v.recorded === 'number');
  const sorted = values.map(v => ({ ...v, value: posterior || (!mixture && typeof v.recorded === 'number')
    ? Number(v.recorded) : v.distance })).sort((a, b) => posterior ? b.value - a.value : a.value - b.value);
  const max = sorted.reduce((m, v) => Math.max(m, v.value), 0);
  const metric = explain.distanceMeasure.toLowerCase().replace(/_/g, ' ');
  return <>
    <BreakdownHeader title={posterior ? 'Posterior probabilities' : mixture ? 'Distances to means' : 'Centroid distances'}>
      {!posterior && <span>{metric}</span>}
    </BreakdownHeader>
    <ExplanationList items={sorted} label={mixture ? 'components' : 'centroids'}
      pinned={sorted.find(v => v.index === selected)}>
      {({ index, value }) => <li key={index}>
        <div className="calc-name">
          <code>{mixture ? 'Component' : 'Centroid'} {index}</code>
          <ValueBar value={value} max={max} />
        </div>
        <div className="calc-line">
          {selected === index && <span>✓ Selected</span>}
          <b title={String(value)}>{display(value)}</b>
        </div>
      </li>}
    </ExplanationList>
  </>;
}
