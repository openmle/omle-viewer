import { describe, expect, it } from 'vitest';
import { initialState, reducer, type AppState, type Selection } from './state.ts';

const node = (id: string): Selection => ({ kind: 'node', id });

describe('SET_STEP_SELECTION', () => {
  const userPicked: AppState = reducer(initialState, { type: 'SET_SELECTION', selection: node('a') });

  it('collapses consecutive steps into one history entry', () => {
    let s = reducer(userPicked, { type: 'SET_STEP_SELECTION', selection: node('s1') });
    s = reducer(s, { type: 'SET_STEP_SELECTION', selection: node('s2') });
    s = reducer(s, { type: 'SET_STEP_SELECTION', selection: node('s3') });
    expect(s.selection).toEqual(node('s3'));
    expect(s.selectionHistory).toEqual([null, node('a'), node('s3')]);
  });

  it('back returns to the user selection made before playback', () => {
    let s = reducer(userPicked, { type: 'SET_STEP_SELECTION', selection: node('s1') });
    s = reducer(s, { type: 'SET_STEP_SELECTION', selection: node('s2') });
    s = reducer(s, { type: 'SELECTION_BACK' });
    expect(s.selection).toEqual(node('a'));
  });

  it('a user click mid-playback is kept in history', () => {
    let s = reducer(userPicked, { type: 'SET_STEP_SELECTION', selection: node('s1') });
    s = reducer(s, { type: 'SET_SELECTION', selection: node('b') });
    s = reducer(s, { type: 'SET_STEP_SELECTION', selection: node('s2') });
    expect(s.selectionHistory).toEqual([null, node('a'), node('s1'), node('b'), node('s2')]);
  });
});

describe('verification inputs in Debug', () => {
  it('clears the previous trace, preserves the original input for reset and clears it on model changes', () => {
    let s = reducer({ ...initialState, inferenceOutputJson: 'old', inferenceSteps: [], inferenceStepIdx: 0 },
      { type: 'REPLACE_DEBUG_INPUT', json: 'batch', verificationIndex: 0 });
    expect(s.inferenceSteps).toBeNull();
    expect(s.inferenceOutputJson).toBeNull();
    s = reducer(s, { type: 'SET_INFERENCE_INPUT', json: 'edited' });
    expect(s.verificationDebug).toEqual({ index: 0, json: 'batch' });
    expect(reducer(s, { type: 'REPLACE_DEBUG_INPUT', json: 'sample' }).verificationDebug).toBeNull();
    s = reducer(s, { type: 'LOAD_MODEL', fileName: 'next', model: {}, validation: { valid: true, errors: [], warnings: [], issues: [] } });
    expect(s.verificationDebug).toBeNull();
    expect(s.inferenceInputJson).toBe('{}');
  });
});
