// Resolving inference steps for the composite scope currently on screen.

import type { Node, StepSnapshot } from '@openmle/omle';

/**
 * The steps belonging to the scope named by `compositePath`.
 *
 * Drilling into a composite replaces the canvas with that composite's
 * interior, so the playback has to follow it down: a composite runs a whole
 * subgraph and reports a single step at the top level, with the interior
 * hanging off it as `children`. Without following the path, no step would
 * carry the ids of the nodes actually on screen and none of them could ever
 * light up.
 *
 * Returns null when the path names a scope whose interior was not captured —
 * an empty composite, or steps produced by an engine predating nested capture.
 * Null is deliberately not "fall back to the enclosing scope": those steps
 * belong to nodes that are not on screen, and replaying them would highlight
 * nothing while looking like it had finished.
 */
export function resolveScopedSteps(
  steps: readonly StepSnapshot[] | null | undefined,
  compositePath: readonly string[],
): StepSnapshot[] | null {
  if (!steps) return null;
  let current = steps;
  for (const name of compositePath) {
    const enclosing = current.find(st => st.nodeName === name);
    if (!enclosing?.children) return null;
    current = enclosing.children;
  }
  return current as StepSnapshot[];
}

// Preview a clicked node without moving the playback cursor. A missing node
// snapshot must never display another node's values under the selection.
export function resultStep(steps: readonly StepSnapshot[], index: number, selectedId: string | null) {
  const active = steps[index];
  return selectedId?.startsWith('node:') && selectedId !== active?.nodeId
    ? steps.find(step => step.nodeId === selectedId)
    : active;
}

export interface PlaybackStep {
  step: StepSnapshot;
  path: string[];
  index: number;
  breakpoint: boolean;
  // Number of counted steps through this stop. Previewing a group adds zero.
  completed: number;
  // Undefined for ordinary nodes. A composite with no recorded children has zero.
  childCount?: number;
  // Preview stop of the immediate enclosing composite, if any.
  parent?: number;
}

export interface PlaybackTimeline {
  stops: PlaybackStep[];
  // Indices into stops. Only these positions count toward the progress total.
  markers: number[];
  // Each group spans a half-open range of markers, including nested groups.
  groups: { stop: number; start: number; end: number }[];
}

export function breakpointId(path: string[], nodeId: string) {
  return JSON.stringify([...path, nodeId]);
}

// The timeline spans graphs, but the inspector, profile and DAG still use
// positions within the displayed graph. Keep the original snapshot and index.
export function playbackTimeline(
  steps: StepSnapshot[] | null, collapsed: ReadonlySet<string>,
  breakpoints: ReadonlySet<string>, nodes?: Node[],
): PlaybackTimeline {
  const stops: PlaybackStep[] = [];
  const markers: number[] = [];
  const groups: PlaybackTimeline['groups'] = [];
  function visit(siblings: StepSnapshot[], path: string[], graph?: Node[], parent?: number) {
    const composites = new Map(graph?.filter(n => n.composite).map(n => [n.name, n.composite]));
    siblings.forEach((step, index) => {
      const breakpoint = breakpoints.has(breakpointId(path, step.nodeId));
      const composite = composites.get(step.nodeName);
      const childCount = step.children?.length ?? (composite ? 0 : undefined);
      const stop = stops.length;
      const children = step.children?.length && !collapsed.has(JSON.stringify([...path, step.nodeName]))
        ? step.children : undefined;
      if (!children?.length) markers.push(stop);
      stops.push({ step, path, index, breakpoint, childCount, parent, completed: markers.length });
      if (children) {
        const group = { stop, start: markers.length, end: markers.length };
        groups.push(group);
        visit(children, [...path, step.nodeName], composite?.nodes, stop);
        group.end = markers.length;
      }
    });
  }
  visit(steps ?? [], [], nodes);
  return { stops, markers, groups };
}
