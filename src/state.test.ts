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
