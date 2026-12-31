import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { Node, OMLEModel, StepSnapshot } from '@openmle/omle';
import { NodeExplanation } from './NodeExplanation.tsx';

const model: OMLEModel = { nodes: [{ name: 'prep', outputs: [{ name: 'X', field_names: ['hours-per-week_f64'] }] }] };
vi.mock('../../../App.tsx', () => ({ useApp: () => ({ state: { model } }) }));

const base: Node = { name: 'test', inputs: [{ name: { value: 'X' } }], outputs: [{ name: 'y' }] };
const trace: StepSnapshot = {
  nodeName: 'test', nodeId: 'node:test', durationMs: 0, warnings: [],
  inputs: { X: { dtype: 'FLOAT64', shape: [1, 1], data: [4] } },
  outputs: { y: { dtype: 'FLOAT64', shape: [1], data: [1] } },
};

function render(node: Node, changes: Partial<StepSnapshot>) {
  return renderToStaticMarkup(createElement(NodeExplanation, { node, step: { ...trace, ...changes } }));
}

it('uses the same five-item preview for transformation calculations and tree paths', () => {
  const transform = render({ ...base, domain: 'omle.feature', op: 'Binarizer' }, {
    outputs: { y: { dtype: 'FLOAT64', shape: [1, 6], data: [1, 0, 0, 0, 0, 0] } },
  });
  const forest = render({ ...base, tree_ensemble: {} }, { explain: {
    type: 'tree_ensemble', aggregation: 'SUM', baseScore: null, classScores: [1],
    trees: Array.from({ length: 6 }, (_, treeIndex) => ({ treeIndex, weight: 1, path: [], leafValue: [1] })),
  } });
  for (const html of [transform, forest]) {
    expect(html).toContain('Calculation → recorded output');
    expect(html).toContain('aria-expanded="false">Show all 6');
  }
  expect(transform).not.toContain('y[5]');
  expect(forest.match(/class="trace-toggle"/g)).toHaveLength(5);
});

it('shows every Bayes class and the resolved field name of the winning class', () => {
  const scores = [-7, -6, -5, -4, -3, -2, -1];
  const html = render({ ...base, op: 'NaiveBayes' }, { explain: {
    type: 'naive_bayes', variant: 'gaussian', numClasses: 7, logPriors: scores, classLogScores: scores,
    featureContributions: [{ featureIndex: 0, name: 'X[0]', value: 4, logLikelihoods: scores }],
  } });
  expect(html.match(/<option/g)).toHaveLength(7);
  expect(html).toContain('Class 6 · winner');
  expect(html).toContain('hours-per-week_f64');
});

it('shows the recorded mixture assignment and probabilities even if the closest mean differs', () => {
  const html = render({ ...base, outputs: [{ name: 'y' }, { name: 'prob' }] }, {
    outputs: { ...trace.outputs, prob: { dtype: 'FLOAT64', shape: [1, 2], data: [0.15, 0.85] } },
    explain: { type: 'clustering', variant: 'gmm', distanceMeasure: 'EUCLIDEAN', selectedCentroid: 0,
      distances: [{ centroidIndex: 0, distance: 1 }, { centroidIndex: 1, distance: 2 }] },
  });
  expect(html).toContain('Posterior probabilities');
  expect(html).toMatch(/Component 1.*✓ Selected.*0\.85.*Component 0/);
});
