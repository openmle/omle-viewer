import { describe, expect, it } from 'vitest';
import type { Node, OMLEModel } from '@openmle/omle';
import { modelEntry, viewerTitles, type ViewerKind } from './modelViewer.ts';
import { resolveFeatureContext } from './components/featureContext.ts';
import { formatNumber } from './components/shared/formatNumber.ts';
import { splitCondition } from './components/shared/treeSplit.ts';
import { tvFloats } from './components/shared/tensorValue.ts';

describe('model navigation', () => {
  const examples: Record<ViewerKind, Partial<Node>> = {
    tree: { tree: {} },
    tree_ensemble: { tree_ensemble: {} },
    linear: { linear: { coefficients: {} } },
    svm: { svm: {} },
    clustering: { clustering: {} },
    naive_bayes: { naive_bayes: { class_log_priors: {} } },
    neural_network: { neural_network: {} },
    anomaly_detection: { anomaly_detection: {} },
    association_rules: { op: 'AssociationRules' },
    knn: { op: 'KNN' },
  };
  for (const kind of Object.keys(examples) as ViewerKind[]) {
    it('opens ' + kind + ' in the selected composite', () => {
      const node = { name: 'predict', domain: 'omle.ml', ...examples[kind] };
      const entry = modelEntry(node, ['pipeline', 'inner']);
      expect(entry?.view).toEqual({
        kind, nodeName: 'predict', compositePath: ['pipeline', 'inner'],
        ...(kind === 'tree' ? { treeIndex: 0 } : {}),
      });
      expect(entry?.label).toContain(viewerTitles[kind]);
    });
  }
  it('leaves transforms, custom operators and composites on the graph', () => {
    expect(modelEntry({ name: 'x', op: 'Cast' })).toBeNull();
    expect(modelEntry({ name: 'x', op: 'KNN', domain: 'custom' })).toBeNull();
    expect(modelEntry({ name: 'x', op: 'AssociationRules', composite: {} })).toBeNull();
  });
});

describe('feature labels', () => {
  const model: OMLEModel = {
    inputs: [
      { name: 'X', type: { dtype: 'FLOAT32', shape: [-1, 2] }, features: [
        { range: { prefix: 'col', width: 2, start: 2, end: 4 } },
      ] },
      { name: 'age', type: { dtype: 'FLOAT32', shape: [-1] }, features: [{}] },
    ],
    nodes: [
      { name: 'cast', op: 'Cast', inputs: [{ name: { value: 'X' } }], outputs: [{ name: 'double' }] },
      { name: 'scale', outputs: [{ name: 'scaled', field_names: ['a', 'b'] }] },
    ],
  };
  it('orders each raw input independently and retains range padding', () => {
    expect(resolveFeatureContext(model, { name: 'fit', inputs: [
      { name: { value: 'age' } }, { name: { value: 'X' } },
    ] }).names).toEqual(['age', 'col02', 'col03']);
  });
  it('preserves the original names through a cast', () => {
    expect(resolveFeatureContext(model, { name: 'fit', inputs: [{ name: { value: 'double' } }] }))
      .toEqual({ names: ['col02', 'col03'], tooltips: ['double.col02', 'double.col03'], inputLabel: 'double' });
  });
  it('respects a selected field and qualified names of intermediate columns', () => {
    expect(resolveFeatureContext(model, { name: 'fit', inputs: [
      { name: { value: 'X', field: 'col03' } }, { name: { value: 'scaled' } },
    ] })).toEqual({ names: ['col03', 'a', 'b'], tooltips: ['X.col03', 'scaled.a', 'scaled.b'], inputLabel: null });
  });
});

it('preserves integer digits and scientific exponents', () => {
  expect([0, 10, 1000, -1200, 1e-10, 0.123456].map(formatNumber))
    .toEqual(['0', '10', '1000', '-1200', '1.000e-10', '0.1235']);
});

it('reads raw encoded float tensors by reference', () => {
  expect(tvFloats({ tensor_ref: { id: 'weights' } }, { tensor_entries: [{ id: 'weights',
    dense: { type: { dtype: 'FLOAT32', shape: [2] }, raw_data: 'AACAPwAAAEA=' },
  }] })).toEqual([1, 2]);
});

it('uses the categorical set at the split offset instead of a numeric threshold', () => {
  expect(splitCondition({ split_op: ['IN_SET'], category_set: [0, 2, 4],
    category_set_offset: [1], category_set_count: [2] }, 0, 0)).toBe('∈ {2, 4}');
  expect(splitCondition({ split_op: ['IS_MISSING'] }, 0, 0)).toBe('is missing');
  expect(splitCondition({ split_op: ['LESS_OR_EQUAL'] }, 0, 1000)).toBe('≤ 1000');
});
