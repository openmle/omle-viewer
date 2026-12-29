import { describe, expect, it } from 'vitest';
import { Engine, type Attribute, type Node, type OMLEModel } from '@openmle/omle';
import { inputSlots } from '../transformations.ts';
import { viewerKind } from '../modelViewer.ts';
import { explainOutputs } from '../outputExplanation.ts';
import { operatorReport } from './index.ts';

const numeric = (data: number[], width = 1) => ({
  type: { dtype: 'FLOAT64' as const, shape: width === 1 ? [data.length] : [data.length / width, width] }, float64_data: data,
});
const strings = (data: string[], width = 1) => ({
  type: { dtype: 'STRING' as const, shape: width === 1 ? [data.length] : [data.length / width, width] }, string_data: data,
});
const tensor = (name: string, data: number[], width = 1) => ({ name, tensor: numeric(data, width) });
const labels = (name: string, data: string[]) => ({ name, tensor: strings(data) });
const weights = { name: 'weights', float64s: [1, 3] };
const classes = labels('classes', ['red', 'blue', 'green']);
const offsets = (name: string) => ({ name, tensor: { type: { dtype: 'INT64' as const, shape: [2] }, int64_data: [0, 3] } });
const components = tensor('components', [1, 0, 0.2, 0.8], 2);
const means = tensor('mean', [1, 2]);
const inputs = {
  X: numeric([3, 4, 0, 0], 2), Y: numeric([2, 1, 0, 0], 2), A: numeric([0, 1]), B: numeric([1, 1]),
  M: numeric([NaN, 4, 1, NaN], 2), token: strings(['red', 'new']),
  words: strings(['blue', 'red', 'blue', 'green', 'grey', ''], 3), sentence: strings(['Blue red blue', 'Green grey']),
};
type Key = keyof typeof inputs;
function op(domain: string, name: string, fields: Key[], attributes: Attribute[] = []): Node {
  return {
    name, domain: 'omle.' + domain, op: name, attributes, inputs: fields.map(value => ({ name: { value } })),
    outputs: name === 'SAMMEVote' || name === 'SoftVote' ?
      [{ name: name + '_p', role: 'PROBABILITY' }, { name: name + '_y', role: 'PREDICTION' }] : [{ name: name + '_y' }]
  };
}
const nodes = [
  op('feature', 'Normalizer', ['X']),
  op('feature', 'PowerTransformer', ['X'], [tensor('lambdas', [0, 1]), means, tensor('scale', [2, 3])]),
  op('feature', 'NormContinuous', ['A'], [tensor('orig_points', [0, 0.5, 1]), tensor('norm_points', [1, 2, 4]), offsets('point_offsets')]),
  op('feature', 'SplineTransformer', ['X'], [tensor('knots', [-1, -1, 0, 0, 2, 2, 4, 4, 5, 5], 2), { name: 'degree', i: 1 }]),
  op('feature', 'LabelEncoder', ['token'], [labels('labels', ['red', 'blue', 'green']), offsets('label_offsets')]),
  op('feature', 'TargetEncoder', ['token'], [labels('categories', ['red', 'blue', 'green']), offsets('category_offsets'),
  tensor('encoded_values', [0.3, 0.4, 0.9]), tensor('default_values', [0.5])]),
  op('feature', 'LabelBinarizer', ['token'], [classes]),
  op('feature', 'MultiLabelBinarizer', ['words'], [classes]),
  op('feature', 'FeatureHasher', ['A', 'token'], [{ name: 'num_features', i: 1 }, { name: 'column_names', strings: ['code', 'colour'] }]),
  op('feature', 'FastICA', ['X'], [components, means, tensor('whitening', [1, 0, 0, 2], 2)]),
  op('feature', 'FactorAnalysis', ['X'], [components, means, tensor('noise_variance', [1, 2])]),
  op('feature', 'KernelPCA', ['X'], [tensor('dual_components', [1, 0, 0, 2], 2), tensor('fit_samples', [3, 4, 4, 4], 2),
  { name: 'kernel', s: 'rbf' }, tensor('kernel_center_row_mean', [0.2, 0.3]), tensor('kernel_center_all_mean', [0.25])]),
  op('feature', 'SparsePCA', ['X'], [components, means]),
  op('feature', 'NMF', ['X'], [components]),
  op('feature', 'LatentDirichletAllocation', ['X'], [tensor('components', [1, 2, 5, 1], 2)]),
  op('feature', 'MissingIndicator', ['M'], [{ name: 'features_mode', s: 'all' }]),
  op('feature', 'KNNImputer', ['M'], [tensor('train_features', [2, 4, 8, 3, 6, 4], 2), { name: 'n_neighbors', i: 2 }, { name: 'weights', s: 'distance' }]),
  op('text', 'Tokenizer', ['sentence']), op('text', 'RegexTokenizer', ['sentence'], [{ name: 'pattern', s: '[a-z]+' }, { name: 'gaps', b: false }]),
  op('text', 'StopWordsRemover', ['words'], [labels('stop_words', ['red'])]),
  op('text', 'NGram', ['words'], [{ name: 'n_min', i: 2 }]),
  op('text', 'HashingVectorizer', ['words'], [{ name: 'num_features', i: 8 }, { name: 'seed', i: 0 }, { name: 'alternate_sign', b: true }, { name: 'index_rule', s: 'abs_mod' }]),
  op('text', 'Word2Vec', ['words'], [labels('vocabulary', ['red', 'blue', 'green']), tensor('embeddings', [1, 0, 0, 1, 2, 2], 2)]),
  op('core', 'WeightedAverage', ['X', 'Y'], [weights]), op('core', 'WeightedSum', ['X', 'Y'], [weights]),
  op('core', 'WeightedMedian', ['A', 'B'], [weights]), op('core', 'WeightedMajorityVote', ['A', 'B'], [weights]),
  op('core', 'MajorityVote', ['A', 'B']), op('core', 'SAMMEVote', ['A', 'B'], [weights]), op('core', 'SoftVote', ['X', 'Y'], [weights]),
];

function run(node: Node, row = 0) {
  const model: OMLEModel = { nodes: [node], outputs: node.outputs, inputs: Object.entries(inputs).map(([name, t]) => ({ name, type: t.type })) };
  const step = new Engine(model).runWithSteps(inputs).steps[0];
  const slots = inputSlots(model, node, step, row);
  const ctx = { node, model, step, slots, row };
  return { ...ctx, report: operatorReport(ctx), lines: explainOutputs(model, node, step, row) };
}
const inspect = (name: string, row = 0) => run(nodes.find(n => n.name === name)!, row);

describe('operator viewers', () => {
  for (const node of nodes) it('inspects both rows from the engine for ' + node.name, () => {
    expect(viewerKind(node)).toBe(node.op);
    for (const row of [0, 1]) {
      const { step, report, lines } = run(node, row);
      expect(step.warnings).toEqual([]);
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.every(line => !/unavailable|No viewer/.test(line.formula))).toBe(true);
      if (['LabelEncoder', 'TargetEncoder', 'SparsePCA'].includes(node.name)) continue;
      for (let i = 0; i < (report.selector?.choices.length ?? 1); i++) {
        const { items, headings } = report.panel(i);
        expect(headings.length).toBeGreaterThan(0);
        expect(items.every(item => item.cells.length === headings.length)).toBe(true);
      }
    }
  });
});

describe('calculated details and recorded outputs', () => {
  it('normalizes by the full row and keeps zero rows unchanged', () => {
    const normal = inspect('Normalizer');
    expect(normal.lines[0]).toMatchObject({ formula: '3 / 5', value: 0.6 });
    expect(inspect('Normalizer', 1).lines[0].formula).toContain('Keep input');
    const slots = [normal.slots[0], { ...normal.slots[1], value: undefined }];
    expect(operatorReport({ ...normal, slots }).explain(0, 'y')?.formula).toContain('complete input');
  });

  it('shows the fitted power and the active spline columns', () => {
    const power = inspect('PowerTransformer');
    expect(power.report.panel(0).items[0].cells[5]).toBeCloseTo(Math.log(4));
    expect(power.lines[0].value).toBeCloseTo((Math.log(4) - 1) / 2);
    const spline = inspect('SplineTransformer');
    expect(spline.report.panel(0).plot?.series.map(s => s.values[90])).toEqual([0, 0.5, 0.5]);
    expect(spline.lines.slice(0, 3).map(l => l.value)).toEqual([0, 0.5, 0.5]);
  });

  it('distinguishes an unknown index from a fitted target fallback', () => {
    expect(inspect('LabelEncoder', 1).lines[0]).toMatchObject({ value: NaN, formula: expect.stringContaining('Unknown category') });
    expect(inspect('TargetEncoder', 1).lines[0]).toMatchObject({ value: 0.5, formula: expect.stringContaining('Default') });
    expect(inspect('MultiLabelBinarizer').lines.map(l => l.value)).toEqual([1, 1, 0]);
  });

  it('accounts for missing indicators and two equally close imputation donors', () => {
    expect(inspect('MissingIndicator').lines.map(l => l.value)).toEqual([1, 0]);
    const knn = inspect('KNNImputer');
    expect(knn.lines[0].value).toBe(4);
    expect(knn.report.panel(0).items.filter(r => r.active).map(r => r.cells)).toEqual([[0, 2, 0, 1], [2, 6, 0, 1]]);
    expect(knn.report.panel(1).items.some(r => r.active)).toBe(false);
  });

  it('avoids choosing imputation donors when trace values are missing', () => {
    const knn = inspect('KNNImputer');
    const slots = [knn.slots[0], { ...knn.slots[1], value: undefined }];
    const report = operatorReport({ ...knn, slots });
    expect(report.panel(0).items.some(r => r.active)).toBe(false);
    expect(report.explain(0, 'y')?.formula).toContain('complete input');
  });

  it('sums centered kernel products and whitened ICA products', () => {
    for (const op of ['FastICA', 'KernelPCA']) {
      const { report, lines } = inspect(op);
      for (const [i, line] of lines.entries()) {
        const sum = report.panel(i).items.reduce((s, r) => s + Number(r.cells[r.cells.length - 1]), 0);
        expect(sum).toBeCloseTo(Number(line.value), 10);
      }
    }
    expect(inspect('NMF').report.panel(0).items[0].cells[5]).toBeCloseTo(3, 3);
    expect(inspect('LatentDirichletAllocation').report.panel(0).items[0].cells[2]).toBe(2);
  });

  it('checks hash bucket sums using signed tokens and distinct colliding features', () => {
    for (const op of ['FeatureHasher', 'HashingVectorizer']) {
      const { report } = inspect(op);
      for (const { cells } of report.panel(0).items) expect(cells[3]).toBe(cells[4]);
    }
    expect(inspect('FeatureHasher').report.panel(0).items[0].active).toBe(true);
    expect(inspect('Word2Vec').lines[1].value).toBeCloseTo(2 / 3);
    expect(inspect('StopWordsRemover').report.panel(0).items[1].cells[2]).toBe('Remove');
    expect(inspect('NGram').lines[0].value).toBe('blue red');
  });

  it('handles weighted reductions, tied votes, class probabilities and row normalization', () => {
    expect(inspect('WeightedAverage').lines[0].value).toBe(2.25);
    expect(inspect('WeightedMedian').report.panel(0).items.find(r => r.active)?.cells[2]).toBe(1);
    expect(inspect('MajorityVote').lines[0].value).toBe(0);
    expect(inspect('WeightedMajorityVote').lines[0].value).toBe(1);
    expect(inspect('SAMMEVote').lines[1].value).toBeCloseTo(1 / (1 + Math.exp(-1)));
    const soft = op('core', 'SoftVote', ['X', 'Y'], [weights, { name: 'normalize_rows', b: true }]);
    expect(run(soft).lines[2]).toMatchObject({ formula: '6 / 16', value: 0.375 });
    expect(run(soft, 1).lines[2]).toMatchObject({ formula: 'Uniform · 1 / 4', value: 0.25 });
  });
});
