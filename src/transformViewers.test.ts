import { describe, expect, it } from 'vitest';
import { Engine, type Node, type OMLEModel } from '@openmle/omle';
import { explainOutputs } from './outputExplanation.ts';
import { quantilePosition, quantileTable } from './quantiles.ts';
import { idfWeights, tokenCounts } from './textTransforms.ts';
import { inputSlots } from './transformations.ts';

const input = (value: string) => [{ name: { value } }];
const numeric = (float64_data: number[], shape = [float64_data.length]) =>
  ({ type: { dtype: 'FLOAT64' as const, shape }, float64_data });

describe('quantile transformation', () => {
  const node: Node = {
    name: 'fit', domain: 'omle.feature', op: 'QuantileTransformer',
    inputs: input('X'), outputs: [{ name: 'q' }], attributes: [
      { name: 'quantiles', tensor: numeric([0, 0.25, 0.5, 0.75, 1]) },
      { name: 'references', tensor_ref: { id: 'matrix' } },
    ],
  };
  const model: OMLEModel = {
    nodes: [node], inputs: [{ name: 'X', type: { dtype: 'FLOAT64', shape: [-1, 2] } }],
    outputs: node.outputs, tensor_entries: [{ id: 'matrix', dense: numeric([0, 2, 2, 4, 6, 1, 3, 5, 7, 9], [2, 5]) }],
  };

  it('matches runtime interpolation, ties and endpoints across features and rows', () => {
    const table = quantileTable(model, node)!;
    const data = [2, 4, -1, 11, 3, 1];
    const step = new Engine(model).runWithSteps({ X: numeric(data, [3, 2]) }).steps[0];
    const levels = data.map((v, i) => quantilePosition(table.feature(i % 2)!, v)?.q);
    expect(levels).toEqual([0.375, 0.375, 0, 1, 0.625, 0]);
    expect(levels).toEqual(step.outputs.q.data);
    expect(explainOutputs(model, node, step, 0)[0].formula).toContain('Tied values');
    expect(explainOutputs(model, node, step, 2)[0].formula).toContain('0.625');
    expect(quantilePosition(table.feature(0)!, NaN)).toBeUndefined();
    expect(quantilePosition(table.feature(0)!, undefined)).toBeUndefined();
    expect(quantileTable({}, node)).toBeUndefined();
  });

  it('shows the percentile before normal conversion and keeps the recorded clipped value', () => {
    const normal = { ...node, attributes: [...node.attributes!, { name: 'output_distribution', s: 'normal' }] };
    const step = new Engine({ ...model, nodes: [normal] }).runWithSteps({ X: numeric([1e-9, 9], [1, 2]) }).steps[0];
    const lines = explainOutputs(model, normal, step, 0);
    expect(lines[0].formula).toContain('Lower endpoint · q = 0');
    expect(lines[1].formula).toContain('clipped Φ⁻¹(q)');
    expect(lines[0].value).toBeCloseTo(-5.19934, 4);
    expect(lines[1].value).toBeCloseTo(5.19934, 4);
  });
});

describe('text vector viewers', () => {
  const counts: Node = {
    name: 'terms', op: 'CountVectorizer', domain: 'omle.text', inputs: input('X'), outputs: [{ name: 'counts' }],
    attributes: [{ name: 'vocabulary', tensor_ref: { id: 'words' } }],
  };
  const idf: Node = {
    name: 'weight', op: 'TfIdfTransformer', domain: 'omle.text', inputs: input('counts'), outputs: [{ name: 'Y' }],
    attributes: [{ name: 'idf', tensor: numeric([2, 0.5, 4]) }],
  };
  const model: OMLEModel = {
    inputs: [{ name: 'X', type: { dtype: 'STRING', shape: [-1, 4] } }], outputs: idf.outputs, nodes: [counts, idf],
    tensor_entries: [{ id: 'words', dense: {
      type: { dtype: 'STRING', shape: [3] }, string_data: ['red', 'blue', 'rain'],
    } }],
  };
  const X = { type: { dtype: 'STRING' as const, shape: [2, 4] }, string_data: ['red', 'red', 'other', '', 'blue', 'rain', '', ''] };

  it('preserves the vocabulary index, ignores padding and distinguishes unknown tokens', () => {
    const [first, second] = new Engine(model).runWithSteps({ X }).steps;
    const data = tokenCounts(model, counts, inputSlots(model, counts, first, 0));
    expect(data.tokens.map(t => t.index)).toEqual([0, 0, undefined]);
    expect(explainOutputs(model, counts, first, 0)[0]).toMatchObject({ feature: 'red', formula: '2 occurrences', value: 2 });
    expect(explainOutputs(model, idf, second, 1)[1]).toMatchObject({ feature: 'blue', formula: '1 × 0.5', value: 0.5 });
  });

  it('distinguishes a binary result from repeated occurrences and partial input', () => {
    const binary = { ...counts, attributes: [...counts.attributes!, { name: 'binary', b: true }] };
    const [first] = new Engine({ ...model, nodes: [binary, idf] }).runWithSteps({ X }).steps;
    expect(explainOutputs(model, binary, first, 0)[0]).toMatchObject({ value: 1, formula: '2 > 0 ? 1 : 0' });
    const cut = { ...first, inputs: { X: { ...first.inputs.X, data: ['red'] } } };
    expect(explainOutputs(model, binary, cut, 0)[0].formula).toContain('Partial input');
    expect(tokenCounts(model, counts, inputSlots(model, counts, cut, 1)).complete).toBe(false);
  });

  it('resolves vocabulary through sublinear TF and stops at unrelated operators', () => {
    const transform = { name: 'tf', inputs: input('counts'), outputs: [{ name: 'tf' }] };
    const labels = (op: string) => idfWeights({ ...model, nodes: [counts, { ...transform, op }] },
      { ...idf, inputs: input('tf') }, []);
    expect(labels('Derive').term(2)).toBe('rain');
    expect(labels('TakeSlots').term(2)).toBe('Feature 2');
  });
});
