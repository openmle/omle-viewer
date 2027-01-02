import { describe, expect, it } from 'vitest';
import { initialState, reducer, type AppState, type Selection } from './state.ts';

const node = (id: string): Selection => ({ kind: 'node', id });

describe('Inspector overview', () => {
  const load = (state: AppState) => reducer(state, {
    type: 'LOAD_MODEL', fileName: 'pipeline.omle', model: {},
    validation: { valid: true, errors: [], warnings: [], issues: [] },
  });
  const overview: Selection = { kind: 'overview', id: 'overview' };

  it('keeps the chosen graph direction when closing and opening a model', () => {
    const vertical = reducer(load(initialState), { type: 'TOGGLE_GRAPH_DIRECTION' });
    const reopened = load(reducer(vertical, { type: 'CLEAR_MODEL' }));
    expect(reopened.graphDirection).toBe('TB');
    expect(reducer(reopened, { type: 'TOGGLE_GRAPH_DIRECTION' }).graphDirection).toBe('LR');
  });

  it('returns from a tree to the graph on Inspector Back without discarding toolbar history', () => {
    const selected = reducer(load(initialState), { type: 'SET_SELECTION', selection: node('forest') });
    const ensemble = reducer(selected, { type: 'NAV_PUSH', entry: {
      label: 'Forest', view: { kind: 'tree_ensemble', nodeName: 'forest', compositePath: [] },
    } });
    const tree = reducer(ensemble, { type: 'NAV_PUSH', entry: {
      label: 'Tree', view: { kind: 'tree', nodeName: 'forest', compositePath: [], treeIndex: 2 },
    } });
    const back = reducer(tree, { type: 'SELECTION_BACK' });
    expect(back).toMatchObject({ selection: overview, navCursor: 0, selectionCursor: 0 });
    expect(back.navHistory).toBe(tree.navHistory);
    expect(back.selectionHistory).toBe(tree.selectionHistory);
    expect(reducer(back, { type: 'NAV_FORWARD' }).navCursor).toBe(1);
    expect(reducer(back, { type: 'SELECTION_FORWARD' })).toMatchObject({ selection: node('forest'), navCursor: 0 });
  });

  it('leaves a transformation on Inspector Forward and restores a previous composite on Back', () => {
    const child = { ...node('join'), compositePath: ['prep'] };
    const nested = reducer(load(initialState), { type: 'LOCATE', selection: child });
    const top = reducer(nested, { type: 'LOCATE', selection: { kind: 'input', id: 'data' } });
    const back = reducer(top, { type: 'SELECTION_BACK' });
    expect(back.navHistory[back.navCursor].view).toEqual({ kind: 'composite', compositePath: ['prep'] });
    const detail = reducer(back, { type: 'NAV_PUSH', entry: {
      label: 'Join', view: { kind: 'Concat', nodeName: 'join', compositePath: ['prep'] },
    } });
    const forward = reducer(detail, { type: 'SELECTION_FORWARD' });
    expect(forward).toMatchObject({ selection: top.selection, navCursor: 0, selectionCursor: 2 });
    expect(reducer(forward, { type: 'SELECTION_BACK' })).toMatchObject({ selection: child, navCursor: 1 });
  });

  it('closes the JSON editor when a model is loaded, replaced or closed', () => {
    const open = (state: AppState) => reducer(state, { type: 'SET_JSON_EDITOR', visible: true });
    const loaded = load(open(initialState));
    expect(loaded.showJsonEditor).toBe(false);
    const editing = open(loaded);
    expect(editing.showJsonEditor).toBe(true);
    expect(reducer(editing, { type: 'SET_JSON_EDITOR', visible: false })).toEqual(loaded);
    expect(load(editing).showJsonEditor).toBe(false);
    expect(reducer(editing, { type: 'CLEAR_MODEL' }).showJsonEditor).toBe(false);
  });

  it('inspects the current composite on entry and after clearing a child selection', () => {
    const inside = reducer(load(initialState), { type: 'NAV_PUSH', entry: {
      label: 'prep', view: { kind: 'composite', compositePath: ['prep'] },
    } });
    expect(inside.selection).toEqual({ kind: 'composite', id: 'prep', compositePath: [] });
    const nested = reducer(inside, { type: 'NAV_PUSH', entry: {
      label: 'encode', view: { kind: 'composite', compositePath: ['prep', 'encode'] },
    } });
    const owner = { kind: 'composite', id: 'encode', compositePath: ['prep'] };
    expect(nested.selection).toEqual(owner);
    const child = { ...node('encode'), compositePath: ['prep', 'encode'] };
    const selected = reducer(nested, { type: 'SET_SELECTION', selection: child });
    const cleared = reducer(selected, { type: 'SET_SELECTION', selection: null });
    expect(cleared.selection).toEqual(owner);
    const back = reducer(cleared, { type: 'SELECTION_BACK' });
    expect(back).toMatchObject({ selection: child, navCursor: 2 });
    expect(reducer(back, { type: 'SELECTION_FORWARD' })).toMatchObject({ selection: owner, navCursor: 2 });
    const home = reducer(cleared, { type: 'SET_SELECTION', selection: overview });
    expect(home.selection).toEqual(overview);
    expect(reducer(home, { type: 'SET_SELECTION', selection: null }).selection).toEqual(owner);
  });

  it('keeps a selected composite on entry without duplicating its Inspector history', () => {
    const selected = reducer(load(initialState), { type: 'SET_SELECTION', selection: node('prep') });
    const inside = reducer(selected, { type: 'NAV_PUSH', entry: {
      label: 'prep', view: { kind: 'composite', compositePath: ['prep'] },
    } });
    expect(inside.selectionHistory).toBe(selected.selectionHistory);
    expect(inside.selection).toEqual(node('prep'));
    expect(reducer(selected, { type: 'SET_SELECTION', selection: null }).selection).toBeNull();
  });

  it('keeps the current graph when returning Home from a nested node', () => {
    const selection: Selection = { kind: 'node', id: 'scale', compositePath: ['prep'] };
    const selected = reducer(load(initialState), { type: 'LOCATE', selection });
    const home = reducer(selected, { type: 'SET_SELECTION', selection: overview });
    expect(home.navHistory[home.navCursor].view).toEqual({ kind: 'composite', compositePath: ['prep'] });
    const back = reducer(home, { type: 'SELECTION_BACK' });
    expect(back.selection).toEqual(selection);
    expect(reducer(back, { type: 'SELECTION_FORWARD' }).selection).toEqual(overview);
  });

  it('resets the overview and selection history when a replacement file has the same name', () => {
    const first = reducer(load(initialState), { type: 'SET_SELECTION', selection: node('old') });
    const second = load(first);
    expect(second.modelRevision).not.toBe(first.modelRevision);
    expect(second.selectionHistory).toEqual([overview]);
    expect(second.selection).toEqual(overview);
  });
});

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

describe('panel visibility', () => {
  it('keeps visibility separate from sizes, tabs, drafts and node selections', () => {
    const prior = { ...initialState, inspectorWidth: 390, inferenceInputJson: 'draft', bottomTab: 'debug' as const };
    let state = reducer(prior, { type: 'SET_PANEL_VISIBLE', panel: 'inspector', visible: false });
    state = reducer(state, { type: 'SET_STEP_SELECTION', selection: node('step') });
    expect(state.panels).toEqual({ bottom: true, inspector: false });
    state = reducer(state, { type: 'SET_PANEL_VISIBLE', panel: 'inspector', visible: true });
    expect(state).toMatchObject({ panels: prior.panels, selection: node('step'), inspectorWidth: 390,
      bottomTab: 'debug', inferenceInputJson: 'draft' });
  });

  it('opens only the bottom panel when sending a verification case to Debug', () => {
    const hidden = { ...initialState, panels: { bottom: false, inspector: false } };
    const state = reducer(hidden, { type: 'REPLACE_DEBUG_INPUT', json: 'batch', verificationIndex: 0 });
    expect(state.panels).toEqual({ bottom: true, inspector: false });
    expect(state.bottomTab).toBe('debug');
  });
});

it('closes a model and clears playback and navigation without changing hidden panels', () => {
  const panels = { bottom: false, inspector: false };
  const open = reducer({ ...initialState, model: {}, panels, inferenceSteps: [], inferenceStepIdx: 0 },
    { type: 'NAV_PUSH', entry: { view: { kind: 'composite', compositePath: ['prep'] }, label: 'prep' } });
  const closed = reducer(open, { type: 'CLEAR_MODEL' });
  expect(closed).toMatchObject({ model: null, panels, inferenceSteps: null, inferenceStepIdx: -1, navCursor: 0 });
  expect(closed.navHistory).toEqual(initialState.navHistory);
});

describe('composite debug navigation', () => {
  function step(nodeName: string, children?: AppState['inferenceSteps']) {
    return { nodeName, nodeId: 'node:' + nodeName, inputs: {}, outputs: {},
      warnings: [], durationMs: 1, children: children ?? undefined };
  }
  const steps = [
    step('cast'),
    step('prep', [step('scale'), step('encode', [step('index'), step('encode')]), step('assemble')]),
    step('predict'),
  ];
  const run = reducer(initialState, { type: 'SET_INFERENCE_STEPS', steps });
  const parent = reducer(run, { type: 'SET_INFERENCE_STEP_IDX', idx: 1 });
  const open = (state: AppState, path: string[]) => reducer(state, {
    type: 'NAV_PUSH', entry: { view: { kind: 'composite', compositePath: path }, label: path[path.length - 1] },
  });

  it('keeps the playback position when leaving a dedicated viewer within a composite', () => {
    const inside = open(parent, ['prep']);
    const selection = { ...node('assemble'), compositePath: ['prep'] };
    const viewed = reducer(reducer(inside, { type: 'SET_SELECTION', selection }), {
      type: 'NAV_PUSH', entry: { label: 'Join', view: { kind: 'Concat', nodeName: 'assemble', compositePath: ['prep'] } },
    });
    const back = reducer(viewed, { type: 'SELECTION_BACK' });
    expect(back).toMatchObject({ navCursor: 1, selection: inside.selection, inferenceStepIdx: inside.inferenceStepIdx });
    expect(reducer(back, { type: 'SELECTION_FORWARD' })).toMatchObject({
      navCursor: 1, selection, inferenceStepIdx: inside.inferenceStepIdx,
    });
  });

  it('supports a direct jump past a composite and starts a drilled graph at the first child regardless of parent index', () => {
    const next = reducer(parent, { type: 'SET_INFERENCE_STEP_IDX', idx: 2 });
    expect(next.selection).toEqual(node('predict'));
    expect(next.navCursor).toBe(0);
    const child = reducer(parent, { type: 'SET_INFERENCE_STEP_IDX', path: ['prep'], idx: 0 });
    expect(child.inferenceStepIdx).toBe(0);
    expect(child.selection).toEqual({ ...node('scale'), compositePath: ['prep'] });
    expect(child.inferenceSteps).toBe(steps);
    expect(open(parent, ['prep']).selection).toEqual(child.selection);
  });

  it('jumps directly to a child and restores the enclosing step at each level', () => {
    let s = reducer(run, { type: 'SET_INFERENCE_STEP_IDX', path: ['prep'], idx: 2 });
    expect(s.selection).toEqual({ ...node('assemble'), compositePath: ['prep'] });
    s = reducer(s, { type: 'SET_INFERENCE_STEP_IDX', path: ['prep', 'encode'], idx: 0 });
    expect(s.navCursor).toBe(2);
    expect(s.selection).toEqual({ ...node('index'), compositePath: ['prep', 'encode'] });
    s = reducer(s, { type: 'SET_INFERENCE_STEP_IDX', idx: 1 });
    expect(s.selection).toEqual({ ...node('encode'), compositePath: ['prep', 'encode'] });
    s = reducer(s, { type: 'STEP_OUT' });
    expect(s.selection).toEqual({ ...node('encode'), compositePath: ['prep'] });
    expect(s.inferenceStepIdx).toBe(1);
    s = reducer(s, { type: 'SET_INFERENCE_STEP_IDX', idx: 2 });
    s = reducer(s, { type: 'STEP_OUT' });
    expect(s.selection).toEqual(node('prep'));
    expect(s.inferenceStepIdx).toBe(1);
    expect(s.navCursor).toBe(0);
    expect(s.inferenceSteps).toBe(steps);
    expect(reducer(s, { type: 'STEP_OUT' })).toBe(s);
  });

  it('synchronizes breadcrumbs, Back and Forward with the visible graph', () => {
    const inner = open(open(run, ['prep']), ['prep', 'encode']);
    const outer = reducer(inner, { type: 'NAV_BACK' });
    expect(outer.selection?.id).toBe('encode');
    expect(outer.inferenceStepIdx).toBe(1);
    const again = reducer(outer, { type: 'NAV_FORWARD' });
    expect(again.inferenceStepIdx).toBe(0);
    expect(again.selection?.id).toBe('index');
    const top = reducer(again, { type: 'NAV_GOTO', cursor: 0 });
    expect(top.selection).toEqual(node('prep'));
    expect(top.inferenceStepIdx).toBe(1);
  });

  it('does not use a parent snapshot when children are missing or a trace was cleared', () => {
    const request = { type: 'SET_INFERENCE_STEP_IDX' as const, path: ['prep'], idx: 0 };
    for (const children of [undefined, []]) {
      const s = reducer(run, { type: 'SET_INFERENCE_STEPS', steps: [step('prep', children)] });
      expect(reducer(s, request)).toBe(s);
      const inside = open(s, ['prep']);
      expect(inside.inferenceStepIdx).toBe(-1);
      expect(reducer(inside, { type: 'NAV_BACK' }).inferenceStepIdx).toBe(0);
    }
    const cleared = reducer(parent, { type: 'SET_INFERENCE_STEPS', steps: null });
    expect(reducer(cleared, request)).toBe(cleared);
    expect(reducer(run, { ...request, idx: 3 })).toBe(run);
  });
});

describe('composite playback', () => {
  const step = (nodeName: string) => ({ nodeName, nodeId: 'node:' + nodeName,
    inputs: {}, outputs: {}, warnings: [], durationMs: 1 });
  const steps = [
    { ...step('prep'), children: [{ ...step('encode'), children: [step('a'), step('b')] }] },
    step('predict'),
  ];

  const toggle = { type: 'TOGGLE_COMPOSITE_STEPS' as const, path: [], idx: 0 };

  it('keeps the current step and recorded results when toggling other groups', () => {
    const run = reducer({ ...initialState, inferenceOutputJson: 'result' }, { type: 'SET_INFERENCE_STEPS', steps });
    expect(run.selection).toEqual(node('prep'));
    expect(run.collapsedComposites.size).toBe(0);
    const last = reducer(run, { type: 'SET_INFERENCE_STEP_IDX', idx: 1 });
    const single = reducer(last, toggle);
    expect(single.selection).toEqual(node('predict'));
    expect(single.collapsedComposites).toEqual(new Set([JSON.stringify(['prep'])]));
    expect(single.inferenceSteps).toBe(steps);
    expect(single.inferenceOutputJson).toBe('result');
    expect(reducer(single, toggle).collapsedComposites.size).toBe(0);
    expect(reducer(single, { ...toggle, idx: 1 })).toBe(single);
    expect(reducer(single, { type: 'CLEAR_MODEL' }).collapsedComposites.size).toBe(0);
  });

  it('returns to a collapsed parent and reveals ancestors when jumping directly to children', () => {
    const run = reducer(initialState, { type: 'SET_INFERENCE_STEPS', steps });
    const jump = { type: 'SET_INFERENCE_STEP_IDX' as const, path: ['prep', 'encode'], idx: 1 };
    const child = reducer(run, jump);
    const inner = reducer(child, { ...toggle, path: ['prep'] });
    expect(inner.selection).toEqual({ ...node('encode'), compositePath: ['prep'] });
    const outer = reducer(inner, toggle);
    expect(outer.selection).toEqual(node('prep'));
    expect(outer.collapsedComposites.size).toBe(2);
    expect(reducer(outer, toggle).collapsedComposites).toEqual(inner.collapsedComposites);
    const revealed = reducer(outer, jump);
    expect(revealed.selection).toEqual(child.selection);
    expect(revealed.collapsedComposites.size).toBe(0);
  });

  it('moves from a final child to the next parent step and back, even with identical local indices', () => {
    const run = reducer(initialState, { type: 'SET_INFERENCE_STEPS', steps });
    const child = reducer(run, { type: 'SET_INFERENCE_STEP_IDX', idx: 1, path: ['prep', 'encode'] });
    const parent = reducer(child, { type: 'SET_INFERENCE_STEP_IDX', idx: 1, path: [] });
    expect(parent.selection).toEqual(node('predict'));
    expect(parent.navCursor).toBe(0);
    const back = reducer(parent, { type: 'SET_INFERENCE_STEP_IDX', idx: 1, path: ['prep', 'encode'] });
    expect(back.selection).toEqual(child.selection);
    expect(back.navHistory).toEqual(child.navHistory);
  });
});
