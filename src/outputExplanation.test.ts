import { describe, expect, it } from 'vitest';
import { Engine, type Node, type OMLEModel, type StepSnapshot } from '@openmle/omle';
import { rowExplanation } from './modelExplanation.ts';
import { explainOutputs } from './outputExplanation.ts';

const base: Node = { name: 'operator', inputs: [{ name: { value: 'X' } }], outputs: [{ name: 'Y' }] };
function tensor(data: number[], cols = 1) {
  return { shape: [data.length / cols, cols], dtype: 'FLOAT64', data };
}
const step: StepSnapshot = {
  nodeId: 'node:operator', nodeName: 'operator', warnings: [], durationMs: 0,
  inputs: { X: tensor([1, 3, 5, 7], 2) }, outputs: { Y: tensor([0, 0, 2, 1], 2) },
};

describe('debug output explanations', () => {
  it('pairs each cast or copy output with its own input, even when recorded out of order', () => {
    const node: Node = { ...base, domain: 'omle.core', op: 'Cast',
      inputs: [{ name: { value: 'X' } }, { name: { value: 'Z' } }],
      outputs: [{ name: 'Y' }, { name: 'W' }] };
    const snapshot = { ...step, inputs: { ...step.inputs, Z: tensor([8, 9]) },
      outputs: { W: tensor([8, 9]), Y: step.inputs.X } };
    expect(explainOutputs({}, node, snapshot, 1).map(line => line.formula))
      .toEqual(['FLOAT64(9)', 'FLOAT64(5)', 'FLOAT64(7)']);
    for (const op of ['Identity', 'SparseToDense', 'DenseToSparse']) {
      expect(explainOutputs({}, { ...node, op }, snapshot, 1).map(line => line.formula))
        .toEqual(['Copy Z[0] (9)', 'Copy X[0] (5)', 'Copy X[1] (7)']);
    }
  });

  it('matches the engine for fitted scalers, including a constant feature and a custom range', () => {
    const type = { dtype: 'FLOAT64' as const, shape: [-1, 2] };
    const parameter = (name: string, values: number[]) => ({
      name, tensor: { type: { ...type, shape: [2] }, float64_data: values },
    });
    const scale = parameter('scale', [2, 4]);
    const cases = [
      { op: 'RobustScaler', attributes: [parameter('center', [1, 3]), scale],
        formulas: ['(5 − 1) / 2', '(7 − 3) / 4'], values: [2, 1] },
      { op: 'MaxAbsScaler', attributes: [scale], formulas: ['5 / 2', '7 / 4'], values: [2.5, 1.75] },
      { op: 'MinMaxScaler', attributes: [parameter('data_min', [1, 7]), parameter('data_max', [8, 0]),
        { name: 'feature_range_min', f64: -1 }], formulas: ['(5 − 1) / 8 × 2 − 1', 'Zero data range → -1'], values: [0, -1] },
    ];
    for (const { op, attributes, formulas, values } of cases) {
      const node = { ...base, op, domain: 'omle.feature', attributes };
      const model = { inputs: [{ name: 'X', type }], outputs: [{ name: 'Y', type }], nodes: [node] };
      const { steps } = new Engine(model).runWithSteps({
        X: { type: { ...type, shape: [1, 2] }, float64_data: [5, 7] },
      });
      const lines = explainOutputs(model, node, steps[0], 0);
      expect(lines.map(l => l.formula)).toEqual(formulas);
      expect(lines.map(l => l.value)).toEqual(values);
    }
  });

  it('uses the selected row, including a recorded zero and truncated tensor prefixes', () => {
    const node = { ...base, op: 'StandardScaler', attributes: [
      { name: 'mean', float64s: [1, 3] }, { name: 'scale', float64s: [2, 4] },
    ] };
    expect(explainOutputs({}, node, step, 0)[0]).toMatchObject({ name: 'Y[0]', formula: '(1 − 1) / 2', value: 0 });
    const partial = { ...step, inputs: { X: { ...step.inputs.X, data: [1, 3, 5] } } };
    const lines = explainOutputs({}, node, partial, 1);
    expect(lines[0]).toMatchObject({ formula: '(5 − 1) / 2', value: 2 });
    expect(lines[1]).toMatchObject({ formula: expect.stringContaining('unavailable'), value: 1 });
    const cut = { ...step, outputs: { Y: { ...step.outputs.Y, data: [0, 0, 2] } } };
    expect(explainOutputs({}, node, cut, 1)).toHaveLength(1);
  });

  it('binds references inside derived expressions without executing source text', () => {
    const node = { ...base, op: 'Derive', attributes: [{ name: 'expr', expr: { apply: {
      function: 'omle.functions.multiply', arguments: [{ ref: { value: 'X' } }, { literal: { int_value: 2 } }],
    } } }] };
    const snapshot = { ...step, outputs: { Y: tensor([2, 6, 10, 14], 2) } };
    expect(explainOutputs({}, node, snapshot, 1)[1]).toMatchObject({
      feature: '(X * 2)', formula: '(7 * 2)', value: 14,
    });
  });

  it('explains repeated slot selections with the original column and polynomial powers', () => {
    const take = { ...base, op: 'TakeSlots', attributes: [{ name: 'indices', ints: [1, 1] }] };
    expect(explainOutputs({}, take, step, 1).map(x => x.formula)).toEqual(['Copy X[1] (7)', 'Copy X[1] (7)']);
    const poly = { ...base, op: 'PolynomialFeatures', attributes: [
      { name: 'min_degree', i: 2 }, { name: 'max_degree', i: 2 }, { name: 'include_bias', b: false },
    ] };
    expect(explainOutputs({}, poly, step, 1).map(x => x.formula)).toEqual(['(5)^2', '5 × 7']);
  });

  it('matches the active one-hot slot and explains dropped categories', () => {
    const node = { ...base, op: 'OneHotEncoder', attributes: [
      { name: 'categories', strings: ['1', '2', '3'] }, { name: 'drop_last', b: true },
    ] };
    const trace = { ...step, inputs: { X: tensor([1, 3]) }, outputs: { Y: tensor([1, 0, 0, 0], 2) } };
    expect(explainOutputs({}, node, trace, 0)[0].formula).toContain('matches');
    expect(explainOutputs({}, node, trace, 1)[1].formula).toContain('Dropped');
  });

  it('traces composite outputs to the correct internal alias', () => {
    const node = { ...base, composite: { output_aliases: [{ from_name: 'inner', to_name: 'Y' }] } };
    const child = { ...step, nodeName: 'join', outputs: { inner: step.outputs.Y } };
    expect(explainOutputs({}, node, { ...step, children: [child] }, 1)[0])
      .toMatchObject({ feature: 'join', formula: 'Forward inner[0] (2)' });
  });

  it('keeps the recorded result even if a custom operator has no known formula', () => {
    const node = { ...base, domain: 'example', op: 'StandardScaler' };
    expect(explainOutputs({}, node, step, 1)[1]).toMatchObject({ value: 1, formula: expect.stringContaining('unavailable') });
  });

  it('rebuilds linear scores from the new row and never reuses the first row on a partial trace', () => {
    const node: Node = { ...base, op: 'Linear', domain: 'omle.ml', linear: {
      coefficients: { tensor: { type: { dtype: 'FLOAT64', shape: [2] }, float64_data: [2, -1] } },
      task_type: 'BINARY', post_transform: 'SIGMOID',
    }, outputs: [{ name: 'prediction', role: 'PREDICTION' }, { name: 'p', role: 'PROBABILITY' }] };
    const model: OMLEModel = { nodes: [node], inputs: [{ name: 'X' }], outputs: node.outputs };
    const trace = new Engine(model).runWithSteps(step.inputs).steps[0];
    const explain = rowExplanation(model, node, trace, 1);
    expect(explain).toMatchObject({ type: 'linear', rawScores: [3] });
    expect(explainOutputs(model, node, { ...trace, explain }, 1).map(e => e.formula)).toEqual([
      expect.stringContaining('argmax(p)'), '1 − sigmoid(3)', 'sigmoid(3)',
    ]);
    expect(rowExplanation(model, node, { ...trace, inputs: { X: { ...step.inputs.X, data: [1, 3, 5] } } }, 1)).toBeUndefined();
  });

  it('explains linear SVM margins with the same feature products as linear models', () => {
    const node: Node = { ...base, op: 'SVM', domain: 'omle.ml', svm: {
      task_type: 'BINARY', linear: {
        coefficients: { tensor: { type: { dtype: 'FLOAT64', shape: [2] }, float64_data: [2, -1] } },
        intercept: { tensor: { type: { dtype: 'FLOAT64', shape: [1] }, float64_data: [-1] } },
      },
    }, outputs: [{ name: 'label', role: 'PREDICTION' }, { name: 'margin', role: 'SCORE' }] };
    const model = { inputs: [{ name: 'X' }], nodes: [node], outputs: node.outputs };
    const trace = new Engine(model).runWithSteps(step.inputs).steps[0];
    for (const row of [0, 1]) {
      const explain = rowExplanation(model, node, trace, row);
      expect(explain).toMatchObject({ type: 'linear', rawScores: [trace.outputs.margin.data?.[row]] });
      if (explain?.type !== 'linear') throw new Error('Expected linear contributions');
      const sum = explain.contributions.reduce((n, f) => n + f.contributions[0], explain.intercept[0]);
      expect(sum).toBe(row ? 2 : -2);
      expect(explainOutputs(model, node, { ...trace, explain }, row)[1].terms).toBeUndefined();
    }
    expect(rowExplanation(model, node, { ...trace, inputs: { X: { ...step.inputs.X, data: [1] } } }, 0)).toBeUndefined();
  });

  it('links an isolation score to the offset, decision and classification', () => {
    const node: Node = { ...base, op: 'AnomalyDetection', anomaly_detection: {
      isolation_forest: { max_samples: 2, offset: { double_value: -0.5 }, trees: [{
        node_kind: ['LEAF'], leaf_value: { tensor: { type: { dtype: 'FLOAT64', shape: [1] }, float64_data: [1] } },
      }] },
    }, outputs: [{ name: 'score', role: 'SCORE' }, { name: 'decision_value', role: 'TRANSFORMED_VALUE' },
      { name: 'prediction', role: 'PREDICTION' }] };
    const trace = { ...step, outputs: { score: tensor([-0.5]), decision_value: tensor([0]), prediction: tensor([1]) } };
    expect(explainOutputs({}, node, trace, 0).map(e => e.formula)).toEqual(['−2^(−1 / 1)', '-0.5 − (-0.5)', '0 ≥ 0 · Inlier']);
  });

  it('reconstructs a standalone decision path for the selected row', () => {
    const node: Node = { ...base, op: 'Tree', domain: 'omle.ml', tree: {
      node_kind: ['BRANCH', 'LEAF', 'LEAF'], split_feature: [1], split_op: ['LESS_OR_EQUAL'],
      children_index: [1, 2], children_offset: [0], children_count: [2],
      split_threshold: { tensor: { type: { dtype: 'FLOAT64', shape: [1] }, float64_data: [5] } },
      leaf_value: { tensor: { type: { dtype: 'FLOAT64', shape: [3] }, float64_data: [0, 12, 14] } },
    } };
    const model: OMLEModel = { nodes: [node], inputs: [{ name: 'X' }], outputs: node.outputs };
    const trace = new Engine(model).runWithSteps(step.inputs).steps[0];
    expect(rowExplanation(model, node, trace, 1)).toMatchObject({
      trees: [{ leafValue: [14], path: [{ value: 7, goLeft: false }] }],
    });
  });

  it('shows the scores before neural network activation and the recorded probabilities', () => {
    const node: Node = { ...base, domain: 'omle.ml', op: 'NeuralNetwork', neural_network: {
      task_type: 'MULTICLASS', layers: [{
        weights: { tensor: { type: { dtype: 'FLOAT64', shape: [2, 2] }, float64_data: [1, 0, 0, 1] } },
        activation: 'SOFTMAX',
      }] }, outputs: [{ name: 'label', role: 'PREDICTION' }, { name: 'prob', role: 'PROBABILITY' }] };
    const model: OMLEModel = { nodes: [node], inputs: [{ name: 'X' }], outputs: node.outputs };
    const trace = new Engine(model).runWithSteps(step.inputs).steps[0];
    const lines = explainOutputs(model, node, trace, 1);
    expect(lines[0].value).toBe(1);
    expect(lines[2].value).toBeCloseTo(1 / (1 + Math.exp(-2)));
    expect(lines[2].terms).toContain('Output layer scores [5, 7]');
  });

  it('includes the support-vector contribution and bias for RBF scores', () => {
    const node: Node = { ...base, domain: 'omle.ml', op: 'SVM', svm: { task_type: 'BINARY', kernel: {
      kernel_type: 'RBF', gamma: { double_value: 1 },
      support_vectors: { tensor: { type: { dtype: 'FLOAT64', shape: [1, 2] }, float64_data: [1, 3] } },
      dual_coefficients: { tensor: { type: { dtype: 'FLOAT64', shape: [1] }, float64_data: [2] } },
      intercept: { tensor: { type: { dtype: 'FLOAT64', shape: [1] }, float64_data: [-1] } },
    } }, outputs: [{ name: 'label', role: 'PREDICTION' }, { name: 'score', role: 'SCORE' }] };
    const model: OMLEModel = { nodes: [node], inputs: [{ name: 'X' }], outputs: node.outputs };
    const trace = new Engine(model).runWithSteps(step.inputs).steps[0];
    expect(explainOutputs(model, node, trace, 0)[1]).toMatchObject({
      formula: '2 − 1', value: 1, terms: [expect.stringContaining('exp(')],
    });
  });
});
