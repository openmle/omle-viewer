import { expect, test } from 'vitest';
import type { OMLEModel } from '@openmle/omle';
import { captureLabel, captureLimits, debugColumns, debugInputs, firstWarning, runForDebug, traceStats } from './debugTrace.ts';
import { initialState, reducer } from './state.ts';

const model = {
  inputs: [{ name: 'x' }], outputs: [{ name: 'y' }],
  nodes: [{ name: 'copy', op: 'Identity', domain: 'omle.core',
    inputs: [{ name: { value: 'x' } }], outputs: [{ name: 'y' }] }],
};
const values = Array.from({ length: 93 }, (_, i) => i);
const { steps } = runForDebug(model, { x: values }, 50);

const matrix = { dtype: 'FLOAT64', shape: [2, 3], data: [10, 20, 30, 40, 50, 60] };
const producer = { name: 'imputer', outputs: [{ name: 'X', field_names: ['gain', 'loss', 'hours'] }] };
const trace = { ...steps[0], inputs: { X: matrix } };
const hours = { name: { value: 'X', field: 'hours' } };

test('shows only each referenced column, in input order, without modifying the captured tensor', () => {
  const node = { name: 'derive', inputs: [hours, { name: { value: 'X', field: 'gain' } }, hours] };
  const graph = { nodes: [producer, node] };
  expect(debugInputs(graph, [], node, trace)).toEqual([
    ['X.hours', { dtype: 'FLOAT64', shape: [2], data: [30, 60] }],
    ['X.gain', { dtype: 'FLOAT64', shape: [2], data: [10, 40] }],
  ]);
  expect(debugColumns(graph, [], matrix, 'X', ['hours', 'gain'])).toEqual({
    dtype: 'FLOAT64', shape: [2, 2], data: [30, 10, 60, 40],
  });
  const whole = { name: { value: 'X' } };
  expect(debugInputs(graph, [], { ...node, inputs: [whole] }, trace)).toEqual([['X', matrix]]);
  const mixed = debugInputs(graph, [], { ...node, inputs: [whole, hours] }, trace);
  expect(mixed[0][1]).toBe(matrix);
  expect(mixed[1][1].data).toEqual([30, 60]);
  expect(matrix.data).toEqual([10, 20, 30, 40, 50, 60]);
});

test('keeps missing and partial field captures distinct without substituting another column', () => {
  const graph = { nodes: [producer] };
  const partial = { ...matrix, data: [10, 20, 30, 40] };
  const column = debugColumns(graph, [], partial, 'X', ['loss']);
  expect(column.data).toEqual([20]);
  expect(captureLabel(column)).toBe('1 of 2 values captured');
  expect(debugColumns(graph, [], { ...matrix, data: [10] }, 'X', ['hours']).data).toEqual([]);
  expect(debugColumns(graph, [], { ...matrix, data: null }, 'X', ['hours']).data).toBeNull();
  expect(debugColumns(graph, [], matrix, 'X', ['unknown']).data).toEqual([]);
  expect(debugColumns(graph, [], column, 'X', ['loss'])).toEqual(column);
});

test('resolves local outputs, inherited aliases and indexed input features inside composites', () => {
  const graph: OMLEModel = { inputs: [{ name: 'raw', type: { dtype: 'FLOAT64', shape: [-1, 3] },
    features: [{ name: 'age', index: 2 }, { name: 'income', index: 0 }] }],
    nodes: [producer, { name: 'outer', composite: {
      input_aliases: [{ from_name: 'X', to_name: 'source' }],
      nodes: [{ name: 'inner', composite: {
        input_aliases: [{ from_name: 'source', to_name: 'local' }],
        nodes: [{ name: 'copy', outputs: [{ name: 'X', field_names: ['hours', 'gain', 'loss'] }] }],
      } }],
    } }],
  };
  const path = ['outer', 'inner'];
  expect(debugColumns(graph, path, matrix, 'local', ['hours']).data).toEqual([30, 60]);
  expect(debugColumns(graph, path, matrix, 'X', ['hours']).data).toEqual([10, 40]);
  expect(debugColumns(graph, [], matrix, 'raw', ['age']).data).toEqual([30, 60]);
});

test('reports the recorded prefix and describes only captured numeric values', () => {
  const t = steps[0].inputs.x;
  expect(captureLabel(t)).toBe('50 of 93 values captured');
  expect(traceStats(t)).toEqual({ min: 0, max: 49, missing: 0 });
  expect(traceStats({ ...t, data: [NaN, -2, 0, 9] })).toEqual({ min: -2, max: 9, missing: 1 });
  expect(traceStats({ ...t, data: [NaN] })).toEqual({ min: undefined, max: undefined, missing: 1 });
  expect(traceStats({ ...t, data: ['1', ''] })).toBeUndefined();
  expect(traceStats({ ...t, data: null })).toBeUndefined();
});

test('supports the available engine limit and leaves final values intact', () => {
  const result = runForDebug(model, { x: values }, initialState.captureLimit);
  expect(result.output.y.data).toHaveLength(93);
  const t = result.steps[0].outputs.y;
  expect(t.data).toHaveLength(captureLimits.includes(256) ? 93 : 50);
  if (t.data?.length === 93) expect(captureLabel(t)).toBeUndefined();
});

test('surfaces nested execution errors', () => {
  expect(firstWarning(steps)).toBeUndefined();
  expect(firstWarning([{ ...steps[0], children: [{ ...steps[0], warnings: ['bad value'] }] }]))
    .toBe('copy · bad value');
});

test('new input, failed retries, and capture changes invalidate the previous trace', () => {
  const state = { ...initialState, inferenceSteps: steps, inferenceOutputJson: 'old', inferenceStepIdx: 0,
    debugSelection: { node: model.nodes[0], treeIndex: 1, row: 2 } };
  const empty = { inferenceSteps: null, inferenceOutputJson: null, inferenceStepIdx: -1, debugSelection: null };
  expect(reducer(state, { type: 'SET_INFERENCE_INPUT', json: '{' })).toMatchObject(empty);
  expect(reducer(state, { type: 'SET_CAPTURE_LIMIT', limit: 50 })).toMatchObject(empty);
  const failed = reducer(state, { type: 'INFERENCE_ERROR', message: 'Invalid JSON' });
  expect(failed).toMatchObject({ ...empty, inferenceError: 'Invalid JSON' });
  expect(reducer(failed, { type: 'SET_RUNNING_INFERENCE', running: true }).inferenceError).toBeNull();
});
