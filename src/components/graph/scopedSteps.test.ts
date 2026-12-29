// Unit tests for resolveScopedSteps — picking the step list that belongs to the
// composite scope currently on screen.

import { describe, test, expect } from 'vitest';
import type { StepSnapshot } from '@openmle/omle';
import { breakpointId, playbackTimeline, resolveScopedSteps, resultStep } from './scopedSteps.ts';

function step(nodeName: string, children?: StepSnapshot[]): StepSnapshot {
  return {
    nodeName,
    nodeId: `node:${nodeName}`,
    inputs: {},
    outputs: {},
    warnings: [],
    durationMs: 0,
    ...(children ? { children } : {}),
  } as StepSnapshot;
}

const steps: StepSnapshot[] = [
  step('pre', [
    step('imputer'),
    step('scaler'),
    step('deeper', [step('leaf_a'), step('leaf_b')]),
  ]),
  step('clf'),
];

describe('resolveScopedSteps', () => {
  test('an empty path yields the top-level steps', () => {
    expect(resolveScopedSteps(steps, [])!.map(s => s.nodeName)).toEqual(['pre', 'clf']);
  });

  test('a one-level path yields that composite’s interior', () => {
    expect(resolveScopedSteps(steps, ['pre'])!.map(s => s.nodeName))
      .toEqual(['imputer', 'scaler', 'deeper']);
  });

  test('a nested path descends through both composites', () => {
    expect(resolveScopedSteps(steps, ['pre', 'deeper'])!.map(s => s.nodeName))
      .toEqual(['leaf_a', 'leaf_b']);
  });

  test('interior ids keep the node: scheme so they match the drilled-in graph', () => {
    expect(resolveScopedSteps(steps, ['pre'])!.map(s => s.nodeId))
      .toEqual(['node:imputer', 'node:scaler', 'node:deeper']);
  });

  test('null when the named scope captured no interior', () => {
    // 'clf' is not a composite, so there is nothing to descend into. Returning
    // the enclosing scope's steps instead would highlight nodes that are not
    // on screen.
    expect(resolveScopedSteps(steps, ['clf'])).toBeNull();
  });

  test('null when the path names a node that does not exist', () => {
    expect(resolveScopedSteps(steps, ['nope'])).toBeNull();
  });

  test('null when there are no steps at all', () => {
    expect(resolveScopedSteps(null, [])).toBeNull();
    expect(resolveScopedSteps(undefined, ['pre'])).toBeNull();
  });

  test('null for a deep path whose intermediate scope has no interior', () => {
    expect(resolveScopedSteps(steps, ['pre', 'scaler'])).toBeNull();
  });
});

describe('maximized step results', () => {
  test('follows playback when the selection is cleared or is a graph terminal', () => {
    expect(resultStep(steps, 1, null)).toBe(steps[1]);
    expect(resultStep(steps, 0, 'input:x')).toBe(steps[0]);
    expect(resultStep(steps, 1, 'output:y')).toBe(steps[1]);
  });

  test('previews another recorded node in the current scope only', () => {
    const nested = resolveScopedSteps(steps, ['pre'])!;
    expect(resultStep(nested, 0, 'node:scaler')).toBe(nested[1]);
    expect(resultStep(nested, 0, 'node:clf')).toBeUndefined();
    expect(resultStep(nested, 0, 'node:missing')).toBeUndefined();
  });
});

describe('automatic composite playback', () => {
  const pipeline = [step('start'), ...steps];
  test('previews a three-child composite at 0/4 and goes directly to the model after child three', () => {
    const trace = [step('prep', [step('scale'), step('encode'), step('concat')]), step('model')];
    const { stops, markers, groups } = playbackTimeline(trace, new Set(), new Set());
    expect(markers).toEqual([1, 2, 3, 4]);
    expect(groups).toEqual([{ stop: 0, start: 0, end: 3 }]);
    expect(stops.map(s => [s.step.nodeName, s.path, s.completed])).toEqual([
      ['prep', [], 0], ['scale', ['prep'], 1], ['encode', ['prep'], 2], ['concat', ['prep'], 3], ['model', [], 4],
    ]);
    const collapsed = playbackTimeline(trace, new Set([JSON.stringify(['prep'])]), new Set());
    expect(collapsed.groups).toEqual([]);
    expect(collapsed.markers).toEqual([0, 1]);
    expect(collapsed.stops.map(s => s.completed)).toEqual([1, 2]);
  });

  test('keeps the original scope and local index while stepping across nested graphs', () => {
    const { stops: order, groups, markers } = playbackTimeline(pipeline, new Set(), new Set());
    expect(markers).toEqual([0, 2, 3, 5, 6, 7]);
    expect(groups).toEqual([{ stop: 1, start: 1, end: 5 }, { stop: 4, start: 3, end: 5 }]);
    expect(order.map(stop => stop.completed)).toEqual([1, 1, 2, 3, 3, 4, 5, 6]);
    expect(order.map(({ path, index, step }) => [path.join('/'), index, step.nodeName])).toEqual([
      ['', 0, 'start'], ['', 1, 'pre'], ['pre', 0, 'imputer'], ['pre', 1, 'scaler'], ['pre', 2, 'deeper'],
      ['pre/deeper', 0, 'leaf_a'], ['pre/deeper', 1, 'leaf_b'], ['', 2, 'clf'],
    ]);
    expect(order.filter(e => e.childCount !== undefined).map(e => [e.step.nodeName, e.childCount]))
      .toEqual([['pre', 3], ['deeper', 2]]);
    for (const entry of order) {
      expect(resolveScopedSteps(pipeline, entry.path)?.[entry.index]).toBe(entry.step);
    }
  });

  test('collapses sibling and nested groups independently, even with repeated names', () => {
    const branches = ['left', 'right'].map(name => step(name, [step('prep', [step('a'), step('b')])]));
    const collapsed = new Set([JSON.stringify(['left', 'prep'])]);
    const trace = playbackTimeline(branches, collapsed, new Set());
    expect(trace.stops.map(s => [s.step.nodeName, s.parent])).toEqual([
      ['left', undefined], ['prep', 0], ['right', undefined], ['prep', 2], ['a', 3], ['b', 3],
    ]);
    expect(trace.markers).toEqual([1, 4, 5]);
    expect(trace.groups).toEqual([
      { stop: 0, start: 0, end: 1 }, { stop: 2, start: 1, end: 3 }, { stop: 3, start: 1, end: 3 },
    ]);
    collapsed.add(JSON.stringify(['right']));
    const both = playbackTimeline(branches, collapsed, new Set());
    expect(both.markers).toEqual([1, 2]);
    expect(both.groups).toEqual([{ stop: 0, start: 0, end: 1 }]);
  });

  test('distinguishes equal names across graphs and stops at composite breakpoints before the children', () => {
    const nested = [step('same'), step('group', [step('same'), step('other')])];
    const stops = new Set([breakpointId([], 'node:group'), breakpointId(['group'], 'node:same')]);
    const { stops: order, markers } = playbackTimeline(nested, new Set(), stops);
    expect(markers).toEqual([0, 2, 3]);
    expect(order.map(e => e.step)).toEqual(playbackTimeline(nested, new Set(), new Set()).stops.map(e => e.step));
    expect(order.map(e => [e.step.nodeName, e.breakpoint])).toEqual([
      ['same', false], ['group', true], ['same', true], ['other', false],
    ]);
  });

  test('distinguishes composites without recorded children from ordinary steps', () => {
    const empty = [step('missing'), step('empty', []), step('ordinary')];
    const { stops: order, markers, groups } = playbackTimeline(empty, new Set(), new Set(), [{ name: 'missing', composite: { nodes: [] } }]);
    expect(groups).toEqual([]);
    expect(markers).toEqual([0, 1, 2]);
    expect(order.map(e => e.step)).toEqual(empty);
    expect(order.map(e => e.childCount)).toEqual([0, 0, undefined]);
    expect(playbackTimeline(null, new Set(), new Set())).toEqual({ stops: [], markers: [], groups: [] });
  });
});
