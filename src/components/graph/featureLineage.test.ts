import { describe, expect, it } from 'vitest';
import type { Node, OMLEModel } from '@openmle/omle';
import { buildFeatureIndex, slotRanges, traceFeature } from './featureLineage.ts';

const inputs = (...names: string[]) => names.map(value => ({ name: { value } }));
const classifier: Node = {
  name: 'predict', op: 'Linear', linear: { coefficients: {} },
  inputs: inputs('features'), outputs: [{ name: 'score' }],
};
const fromModel = (index: number) => ({ nodeName: 'predict', compositePath: [], index });

describe('feature lineage', () => {
  const example: OMLEModel = {
    inputs: [{ name: 'age' }, { name: 'state' }, { name: 'role' }],
    nodes: [
      classifier, // Serialized order need not be execution order.
      { name: 'index', op: 'OrdinalEncoder', inputs: inputs('state', 'role'), outputs: [{ name: 'codes' }] },
      { name: 'encode', op: 'OneHotEncoder', inputs: inputs('codes'), attributes: [
        { name: 'categories', strings: ['a', 'b', 'c', 'd', 'e'] },
        { name: 'category_offsets', ints: [0, 2, 5] }, { name: 'drop_last', b: true },
      ], outputs: [{ name: 'encoded' }] },
      { name: 'assemble', op: 'Concat', inputs: inputs('age', 'encoded'), outputs: [{ name: 'features' }] },
    ],
  };
  it('shows the correct offsets through ordinal, one-hot and concatenated outputs', () => {
    const trace = traceFeature(buildFeatureIndex(example), { source: 'role', index: 0 });
    expect(trace.stages.map(s => s.node.name)).toEqual(['index', 'encode', 'assemble', 'predict']);
    expect(trace.stages.map(s => s.outputs[0].indices)).toEqual([[1], [1, 2], [2, 3], [0]]);
    expect(trace.stages[3].positions).toEqual([2, 3]);
    expect(trace.stages.some(s => s.possible)).toBe(false);
  });
  it('traces just the selected coefficient to one original input', () => {
    const trace = traceFeature(buildFeatureIndex(example), fromModel(3));
    expect(trace.sources).toEqual([{ name: 'role', indices: [0] }]);
    expect(trace.stages[1].outputs[0].indices).toEqual([2]);
    expect(trace.stages[3].positions).toEqual([3]);
    expect(traceFeature(buildFeatureIndex(example), fromModel(4)).origin).toBeUndefined();
  });
  it('preserves feature indices, name ranges and nested composite aliases', () => {
    const graph = buildFeatureIndex({
      inputs: [{ name: 'raw', type: { dtype: 'FLOAT64', shape: [-1, 4] }, features: [
        { range: { prefix: 'x', start: 0, end: 2 }, index: 2 }, { name: 'other', index: 0 },
      ] }],
      nodes: [{ name: 'prep', inputs: inputs('raw'), outputs: [{ name: 'features' }], composite: {
        input_aliases: [{ from_name: 'raw', to_name: 'local' }],
        output_aliases: [{ from_name: 'scaled', to_name: 'features' }],
        nodes: [
          { name: 'take', op: 'TakeSlots', inputs: inputs('local'), attributes: [{ name: 'names', strings: ['x1', 'other'] }],
            outputs: [{ name: 'pair' }] },
          { name: 'scale', op: 'StandardScaler', inputs: inputs('pair'), outputs: [{ name: 'scaled' }] },
        ],
      } }, classifier],
    });
    expect(traceFeature(graph, fromModel(0)).sources).toEqual([{ name: 'raw', indices: [3] }]);
    expect(traceFeature(graph, { source: 'raw', index: 2 }).stages).toEqual([]);
    const trace = traceFeature(graph, { source: 'raw', index: 0 });
    expect(trace.stages[0].path).toEqual(['prep']);
    expect(trace.stages[3].positions).toEqual([1]);
  });
  it('excludes unused branches and follows named features and expression operands', () => {
    const graph = buildFeatureIndex({
      inputs: [{ name: 'raw', type: { dtype: 'FLOAT64', shape: [-1, 3] },
        features: [{ range: { prefix: 'x', start: 0, end: 3 } }] }],
      nodes: [{ name: 'product', op: 'Derive', inputs: ['x0', 'x1', 'x2'].map(field => ({ name: { value: 'raw', field } })), attributes: [
        { name: 'expr', expr: { apply: { function: 'multiply', arguments: [
          { ref: { value: 'raw', field: 'x0' } }, { ref: { value: 'raw', field: 'x2' } }] } } },
      ], outputs: [{ name: 'features' }] }, classifier],
    });
    expect(traceFeature(graph, fromModel(0)).sources).toEqual([{ name: 'raw', indices: [0, 2] }]);
    expect(traceFeature(graph, { source: 'raw', index: 1 }).stages).toEqual([]);
  });
  it('marks unknown transformations as possible dependencies and respects scope', () => {
    const graph = buildFeatureIndex({
      inputs: [{ name: 'x' }, { name: 'y' }],
      nodes: [{ name: 'custom', op: 'Unknown', inputs: inputs('x', 'y'), outputs: [{ name: 'features' }] }, classifier],
    });
    const trace = traceFeature(graph, fromModel(0));
    expect(trace.stages[0].possible).toBe(true);
    expect(trace.sources.map(s => s.name)).toEqual(['x', 'y']);
    expect(traceFeature(graph, { ...fromModel(0), compositePath: ['other'] }).origin).toBeUndefined();
  });
  it('formats zero-based inclusive runs without filling gaps', () => {
    expect(slotRanges([0, 1, 2, 5, 9, 10])).toBe('0–2, 5, 9–10');
  });
});
