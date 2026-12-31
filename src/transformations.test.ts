import { describe, expect, it } from 'vitest';
import type { Expression, Node, OMLEModel, StepSnapshot } from '@openmle/omle';
import { formatExpr } from './components/shared/formatExpr.ts';
import {
  categoryIndex, cell, encoderGroups, expressionValue, fieldColumn, inputLayout, inputSlots,
  mapSlots, refCell, refLabel, scalerRows, traceSize,
} from './transformations.ts';

const example: OMLEModel = {
  inputs: [{ name: 'age', type: { dtype: 'FLOAT64', shape: [-1] } }],
  nodes: [{ name: 'code', outputs: [{ name: 'encoded', field_names: ['red', 'blue', 'green'] }] }],
};
const inputs = [{ name: { value: 'age' } }, { name: { value: 'encoded' } }];
const trace: StepSnapshot = {
  nodeId: 'node:join', nodeName: 'join', warnings: [], durationMs: 1,
  inputs: {
    age: { shape: [2], dtype: 'FLOAT64', data: [18, 29] },
    encoded: { shape: [2, 3], dtype: 'FLOAT64', data: [1, 0, 0, 0, 1, 0] },
  },
  outputs: { joined: { shape: [2, 4], dtype: 'FLOAT64', data: [18, 1, 0, 0, 29] } },
};

describe('transformation traces', () => {
  it('keeps row strides for a partially captured batch', () => {
    expect(traceSize(trace)).toEqual({ rows: 2, captured: 2, partial: true });
    expect(cell(trace.outputs.joined, 1)).toBe(29);
    expect(cell(trace.outputs.joined, 1, 1)).toBeUndefined();
    expect(cell(trace.inputs.encoded, 0, 3)).toBeUndefined();
    expect(cell(trace.inputs.encoded, 1, 0)).toBe(0);
    expect(cell({ dtype: 'STRING', shape: [1], data: null }, 0)).toBeUndefined();
  });

  it('resolves input widths from snapshots if the graph has dynamic columns', () => {
    const slots = inputSlots({}, { name: 'dynamic', inputs }, trace, 1);
    expect(slots.map(s => s.value)).toEqual([29, 0, 1, 0]);
  });

  it('combines scalars and encoded columns in declared order', () => {
    const node = { name: 'join', op: 'Concat', inputs };
    const slots = inputSlots(example, node, trace, 1);
    expect(slots.map(s => s.name)).toEqual(['age', 'red', 'blue', 'green']);
    const mapping = mapSlots(node, slots);
    expect(mapping.outputs[2].source).toMatchObject({ source: 'encoded', column: 1, value: 1 });
    expect(mapping.dropped).toEqual([]);
  });

  it('counts each Concat input separately in static and partially captured views', () => {
    const node = { name: 'join', op: 'Concat', inputs };
    const groups = [
      { name: 'age', start: 0, count: 1 },
      { name: 'encoded', start: 1, count: 3 },
    ];
    expect(inputLayout(example, node).inputGroups).toEqual(groups);
    const partial = { ...trace, inputs: { ...trace.inputs, encoded: { ...trace.inputs.encoded, data: [1] } } };
    expect(inputLayout({}, node, partial, 1).inputGroups).toEqual(groups);
  });

  it('keeps repeated values, individual fields and expanded ranges in Concat input order', () => {
    const node = { name: 'join', op: 'Concat', inputs: [
      inputs[1], { name: { value: 'encoded', field: 'green' } }, inputs[1],
      { range: { prefix: 'x', start: 1, end: 3 } },
    ] };
    const { inputGroups, slots } = inputLayout(example, node);
    expect(inputGroups).toEqual([
      { name: 'encoded', start: 0, count: 3 },
      { name: 'encoded.green', start: 3, count: 1 },
      { name: 'encoded', start: 4, count: 3 },
      { name: 'x1', start: 7, count: 1 },
      { name: 'x2', start: 8, count: 1 },
    ]);
    expect(slots[3]).toMatchObject({ name: 'green', column: 2 });
    expect(slots[4]).toMatchObject({ name: 'red', column: 0 });
  });

  it('handles reordered and repeated slots without losing discarded features', () => {
    const node = { name: 'select', op: 'TakeSlots', inputs,
      attributes: [{ name: 'indices', ints: [2, 0, 2] }] };
    const { outputs, dropped } = mapSlots(node, inputSlots(example, node));
    expect(outputs.map(o => o.name)).toEqual(['blue', 'age', 'blue']);
    expect(dropped.map(s => s.name)).toEqual(['red', 'green']);
  });

  it('selects named fields and honors output labels', () => {
    const node: Node = { name: 'named', op: 'TakeSlots', inputs,
      attributes: [{ name: 'names', strings: ['blue', 'red'] }],
      outputs: [{ name: 'result', field_names: ['one', 'two'] }] };
    const { outputs } = mapSlots(node, inputSlots(example, node));
    expect(outputs.map(o => [o.name, o.source?.index])).toEqual([['one', 2], ['two', 1]]);
  });

  it('looks up a single field within a captured vector', () => {
    const node = { name: 'select', inputs: [{ name: { value: 'encoded', field: 'green' } }] };
    expect(inputSlots(example, node, trace)[0]).toMatchObject({ column: 2, value: 0, name: 'green' });
  });
});

describe('transform parameters', () => {
  it('reads a center-only scaler with referenced means', () => {
    const model: OMLEModel = { ...example, tensor_entries: [{ id: 'mean',
      dense: { type: { dtype: 'FLOAT64', shape: [4] }, float64_data: [30, 0.2, 0.3, 0.5] } }] };
    const node = { name: 'scale', inputs, attributes: [{ name: 'mean', tensor_ref: { id: 'mean' } }] };
    const { rows, scaled, centered } = scalerRows(model, node, inputSlots(model, node, trace, 1));
    expect(scaled).toBe(false);
    expect(centered).toBe(true);
    expect(rows[2]).toMatchObject({ center: 0.3, scale: 1, input: 1, name: 'blue' });
  });

  it('reads a float32 MinMaxScaler feature_range', () => {
    // Format 0.6.2: a float32 step writes its scalar attributes as f32.
    const node: Node = { name: 'mm', op: 'MinMaxScaler', inputs, attributes: [
      { name: 'feature_range_min', f32: -3 }, { name: 'feature_range_max', f32: 7 }] };
    expect(scalerRows(example, node, inputSlots(example, node, trace, 1)).range)
      .toEqual({ min: -3, max: 7 });
  });

  it('accounts for dropped categories separately for each one-hot input', () => {
    const node: Node = { name: 'one', op: 'OneHotEncoder', attributes: [
      { name: 'categories', strings: ['a', 'b', 'c', 'd', null] },
      { name: 'category_offsets', ints: [0, 2, 5] }, { name: 'drop_last', b: true },
    ] };
    const groups = encoderGroups({}, node, []);
    expect(groups[0].entries.map(e => e.position)).toEqual([0, undefined]);
    expect(groups[1].entries.map(e => e.position)).toEqual([1, 2, undefined]);
    expect(categoryIndex(groups[1].entries, null)).toBe(2);
    expect(categoryIndex(groups[1].entries, 'unknown')).toBe(-1);
  });

  it('reads ordinal scores, including per-class encodings and fallback values', () => {
    const node: Node = { name: 'ord', op: 'OrdinalEncoder', attributes: [
      { name: 'categories', tensor: { type: { dtype: 'STRING', shape: [2] }, string_data: ['1', '2'] } },
      { name: 'encoded_values', float64s: [0.3, 0.7, 0.2, 0.8] },
      { name: 'default_values', float64s: [0.5, 0.5] }, { name: 'target_kind', s: 'multiclass' },
    ] };
    const [group] = encoderGroups({}, node, []);
    expect(group.entries[1].encoded).toEqual([0.2, 0.8]);
    expect(group.fallback).toEqual([0.5, 0.5]);
    expect(categoryIndex(group.entries, 2)).toBe(1);
    expect(categoryIndex(group.entries, undefined)).toBe(-1);
  });

  it('does not invent mappings for invalid category offsets', () => {
    const node = { name: 'bad', attributes: [
      { name: 'categories', strings: ['a'] }, { name: 'category_offsets', ints: [0, 5, 1] },
    ] };
    expect(encoderGroups({}, node, [])).toEqual([]);
  });
});

it('calculates nested expressions from the selected row and skips missing input', () => {
  const expr: Expression = { apply: { function: 'omle.functions.add', arguments: [
    { ref: { value: 'age' } }, { literal: { int_value: 1 } },
  ] } };
  expect(formatExpr(expr)).toBe('(age + 1)');
  expect(expressionValue(expr, trace, 1, 0)).toBe(30);
  expect(expressionValue(expr, trace, 2, 0)).toBeUndefined();
});

describe('field references', () => {
  const blue = { value: 'encoded', field: 'blue' };

  it('find the named column and read it from the whole value a step records', () => {
    expect(fieldColumn(example, blue)).toBe(1);
    expect(fieldColumn(example, { value: 'encoded', field: 'pink' })).toBe(-1);
    expect(refLabel(blue)).toBe('encoded.blue');
    expect(refCell(example, trace, blue, 0)).toBe(0);
    expect(refCell(example, trace, blue, 1)).toBe(1);
    expect(refCell(example, trace, { value: 'age' }, 1)).toBe(29);
  });

  it('evaluate expressions that read a field', () => {
    const expr: Expression = { apply: { function: 'omle.functions.add', arguments: [
      { ref: { value: 'age' } }, { ref: blue },
    ] } };
    expect(formatExpr(expr)).toBe('(age + encoded.blue)');
    expect(expressionValue(expr, trace, 1, 0, example)).toBe(30);
    expect(expressionValue(expr, trace, 0, 0, example)).toBe(18);
  });

  it('give one slot per field reference, at its column', () => {
    const node: Node = { name: 'pick', inputs: [{ name: blue }, { name: { value: 'encoded', field: 'green' } }] };
    const slots = inputSlots(example, node, trace, 1);
    expect(slots.map(s => [s.source, s.column, s.name, s.value])).toEqual([
      ['encoded', 1, 'blue', 1], ['encoded', 2, 'green', 0]]);
  });
});
