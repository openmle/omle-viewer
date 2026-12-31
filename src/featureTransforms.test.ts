import { describe, expect, it } from 'vitest';
import type { Node, OMLEModel, SerializedTensor } from '@openmle/omle';
import { conversionRows, intervalGroups, lookupRows, polynomialTerms, projectionMatrix, projectionRows } from './featureTransforms.ts';
import { TRANSFORM_TASK, viewerKind } from './modelViewer.ts';
import { inputSlots, type Cell } from './transformations.ts';

function slots(...values: Cell[]) {
  return values.map((value, index) => ({ index, source: 'X', name: 'x' + index, column: index, value }));
}

describe('interval viewers', () => {
  it('uses independent bucket boundaries and sends equality to the higher bucket', () => {
    const node: Node = { name: 'bucket', op: 'Bucketizer', attributes: [
      { name: 'boundaries', tensor_ref: { id: 'splits' } }, { name: 'boundary_offsets', ints: [0, 2, 3, 3] },
    ] };
    const model: OMLEModel = { tensor_entries: [{ id: 'splits', dense: {
      type: { dtype: 'FLOAT64', shape: [3] }, float64_data: [0, 1, 10],
    } }] };
    const groups = intervalGroups(model, node, slots(0, 10, 20));
    expect(groups.map(g => g.match)).toEqual([1, 1, 0]);
    expect(groups.map(g => g.rule)).toEqual(['[0, 1)', '[10, +∞)', '(−∞, +∞)']);
    expect(intervalGroups({}, node, [])).toEqual([]);
  });

  it('uses the first matching interval and distinguishes missing, unmatched and uncaptured inputs', () => {
    const node: Node = { name: 'map', op: 'Discretizer', attributes: [
      { name: 'bin_left', ints: [0, 1] }, { name: 'bin_right', ints: [1, 3] },
      { name: 'left_closed', bools: [false, true] }, { name: 'right_closed', bools: [true, false] },
      { name: 'bin_values', ints: [5, 9] }, { name: 'bin_offsets', ints: [0, 2] },
      { name: 'map_missing_to', i: 0 }, { name: 'default_value', i: -1 },
    ] };
    const interval = (v: Cell) => intervalGroups({}, node, slots(v))[0];
    expect(interval(1)).toMatchObject({ match: 0, rule: '(0, 1]' });
    expect(interval(2).bins[1]).toEqual({ interval: '[1, 3)', value: 9 });
    expect(interval(0)).toMatchObject({ rule: 'No matching interval', fallback: -1 });
    expect(interval(NaN)).toMatchObject({ rule: 'Missing input', missingValue: 0 });
    expect(interval(undefined).rule).toBeUndefined();
    expect(intervalGroups({}, { ...node, attributes: node.attributes?.slice(1) }, slots(1))).toEqual([]);
  });
});

describe('imputation and type conversion', () => {
  it('keeps input names and imputed output fields aligned with their fill values', () => {
    const node: Node = {
      name: 'imputer_model', op: 'Imputer',
      inputs: [{ name: { value: 'capital-gain' } }, { name: { value: 'hours-per-week' } }],
      outputs: [{ name: 'imputed', field_names: ['capital-gain_imputed', 'hours-per-week_imputed'] }],
      attributes: [{ name: 'fill_tensor', float64s: [0, 40] }],
    };
    const rows = conversionRows({}, node, inputSlots({}, node));
    expect(rows.map(r => [r.name, r.outputName, r.fill])).toEqual([
      ['capital-gain', 'capital-gain_imputed', 0],
      ['hours-per-week', 'hours-per-week_imputed', 40],
    ]);
  });

  it('keeps upstream fields when output names are missing or only partially specified', () => {
    const model: OMLEModel = { nodes: [{ name: 'source', outputs: [{ name: 'X', field_names: ['a', 'b', 'c'] }] }] };
    const node: Node = { name: 'impute', op: 'Imputer', inputs: [{ name: { value: 'X' } }] };
    const inputs = inputSlots(model, node);
    expect(conversionRows(model, node, inputs).map(r => r.name)).toEqual(['a', 'b', 'c']);
    node.outputs = [{ name: 'result', field_names: ['', 'b_filled'] }];
    const rows = conversionRows(model, node, inputs);
    expect(rows.map(r => [r.name, r.outputName])).toEqual([['a', undefined], ['b', 'b_filled'], ['c', undefined]]);
  });

  it('distinguishes a replaced value from an unchanged zero and a partial trace', () => {
    const node = { name: 'impute', attributes: [{ name: 'fill_tensor', float64s: [0, 4, 2] }] };
    const output: SerializedTensor = { dtype: 'FLOAT64', shape: [2, 3], data: [1, 1, 1, 0, 0] };
    const rows = conversionRows({}, node, slots(NaN, 0, undefined), output, 1);
    expect(rows[0]).toMatchObject({ changed: true, missing: true, fill: 0, result: 0 });
    expect(rows[1]).toMatchObject({ changed: false, missing: false, known: true });
    expect(rows[2]).toMatchObject({ changed: false, missing: false, known: false });
  });

  it('preserves empty strings and applies a shared string fill for null inputs', () => {
    const node = { name: 'impute', attributes: [{ name: 'fill_value', s: '' }] };
    const rows = conversionRows({}, node, slots('', null), { dtype: 'STRING', shape: [1, 2], data: ['', ''] });
    expect(rows.map(r => [r.missing, r.changed, r.fill])).toEqual([[false, false, ''], [true, true, '']]);
  });

  it('compares actual cast values before display rounding', () => {
    const output: SerializedTensor = { dtype: 'FLOAT32', shape: [1, 2], data: [Math.fround(0.1), NaN] };
    const rows = conversionRows({}, { name: 'cast' }, slots(0.1, NaN), output);
    expect(rows.map(r => r.changed)).toEqual([true, false]);
  });
});

describe('exact value lookup', () => {
  const node = { name: 'lookup', attributes: [
    { name: 'keys', strings: ['1', '1', null] }, { name: 'values', ints: [7, 9, 11] },
    { name: 'default_value', i: 0 }, { name: 'map_missing_to', i: -1 },
  ] };
  it('uses the first matching key and distinguishes numeric and string keys', () => {
    expect(lookupRows({}, node, '1')?.entries.map(e => e.matched)).toEqual([true, false, false]);
    expect(lookupRows({}, node, 1)).toMatchObject({ rule: 'Default', fallback: 0 });
  });
  it('distinguishes missing, unknown and unavailable inputs', () => {
    for (const input of [NaN, null]) {
      expect(lookupRows({}, node, input)).toMatchObject({ rule: 'Missing input', missing: -1 });
    }
    expect(lookupRows({}, node, undefined)?.rule).toBeUndefined();
    expect(lookupRows({}, { ...node, attributes: node.attributes.slice(0, 1) }, '1')).toBeUndefined();
  });
});

describe('polynomial expansion', () => {
  const node = { name: 'poly', attributes: [{ name: 'max_degree', i: 2 }] };
  it('orders bias, main effects, powers and interactions in OMLE order', () => {
    const terms = polynomialTerms({}, node, 2)!.terms;
    expect(terms.map(t => t.degree)).toEqual([0, 1, 1, 2, 2, 2]);
    expect(terms.map(t => t.factors.reduce((v, f) => v * [2, 3][f.index] ** f.power, 1)))
      .toEqual([1, 2, 3, 4, 6, 9]);
  });
  it('limits generated interactions by degree and distinct input count', () => {
    const options = { ...node, attributes: [...node.attributes, { name: 'min_degree', i: 2 },
      { name: 'include_bias', b: false }, { name: 'interaction_only', b: true }] };
    expect(polynomialTerms({}, options, 3)?.terms.map(t => t.factors.map(f => f.index)))
      .toEqual([[0, 1], [0, 2], [1, 2]]);
    expect(polynomialTerms({}, node, 200)?.limited).toBe(true);
  });
  it('uses referenced powers in their stored order and rejects missing references', () => {
    const model: OMLEModel = { tensor_entries: [{ id: 'm',
      dense: { type: { dtype: 'INT64', shape: [2, 2] }, int64_data: [0, 3, 1, 1] } }] };
    const poly = { ...node, attributes: [...node.attributes, { name: 'powers', tensor_ref: { id: 'm' } }] };
    expect(polynomialTerms(model, poly, 2)?.terms.map(t => t.degree)).toEqual([3, 2]);
    expect(polynomialTerms({}, poly, 2)).toBeUndefined();
  });
});

describe('component projections', () => {
  const matrix = { tensor: { type: { dtype: 'FLOAT64' as const, shape: [2, 2] }, float64_data: [1, 0, -2, 1] } };
  const linear: Node = { name: 'project', op: 'Linear', linear: { task_type: TRANSFORM_TASK, coefficients: matrix },
    outputs: [{ name: 'z', type: { dtype: 'FLOAT64', shape: [-1, 2] }, field_names: ['a', 'b'] }] };
  it('keeps classifiers, regression outputs and nonidentity links in the linear viewer', () => {
    expect(viewerKind(linear)).toBe('projection');
    for (const task_type of ['MULTICLASS', 'BINARY', 'REGRESSION'] as const) {
      expect(viewerKind({ ...linear, linear: { ...linear.linear!, task_type } })).toBe('linear');
    }
    // Its task type says it is a transform, not a guess from its outputs.
    expect(viewerKind({ ...linear, linear: { ...linear.linear!, task_type: undefined } })).toBe('linear');
  });
  it('keeps component labels and leaves uncaptured contributions unavailable', () => {
    const data = projectionMatrix({}, linear)!;
    expect(data.components).toEqual(['a', 'b']);
    expect(projectionRows(data, slots(4, undefined), 1).map(r => r.contribution)).toEqual([-8, undefined]);
  });
  it('centers PCA inputs and projects uncentered SVD inputs', () => {
    const attributes = [{ name: 'components', ...matrix }, { name: 'mean', float64s: [1, 2] }];
    const contributions = (op: string) => projectionRows(projectionMatrix({}, { name: 'x', op, attributes })!,
      slots(4, 5), 1).map(r => r.contribution);
    expect(contributions('PCA')).toEqual([-6, 3]);
    expect(contributions('TruncatedSVD')).toEqual([-8, 5]);
  });
});
