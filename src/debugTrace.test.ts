import { expect, test } from 'vitest';
import { captureLabel, captureLimits, firstWarning, runForDebug, traceStats } from './debugTrace.ts';
import { initialState, reducer } from './state.ts';

const model = {
  inputs: [{ name: 'x' }], outputs: [{ name: 'y' }],
  nodes: [{ name: 'copy', op: 'Identity', domain: 'omle.core',
    inputs: [{ name: { value: 'x' } }], outputs: [{ name: 'y' }] }],
};
const values = Array.from({ length: 93 }, (_, i) => i);
const { steps } = runForDebug(model, { x: values }, 50);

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
