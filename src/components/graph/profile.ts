import type { StepSnapshot } from '@openmle/omle';

// Composite times are inclusive. Only compare siblings in the current scope.
export function executionProfile(steps: readonly StepSnapshot[]) {
  const total = steps.reduce((n, step) => n + step.durationMs, 0);
  const peak = steps.reduce((n, step) => Math.max(n, step.durationMs), 0);
  const rows = steps.map((step, index) => {
    const time = step.durationMs;
    const heat = peak === 0 ? 'none' : time >= peak * .75 ? 'high' : time >= peak * .25 ? 'medium' : 'low';
    return { step, index, time, share: total ? time / total : 0, heat };
  });
  return { total, rows, byId: new Map(rows.map(row => [row.step.nodeId, row])) };
}
