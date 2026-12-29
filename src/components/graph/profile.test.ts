import { describe, expect, it } from 'vitest';
import type { StepSnapshot } from '@openmle/omle';
import { executionProfile } from './profile.ts';

function step(nodeName: string, durationMs: number, children?: StepSnapshot[]): StepSnapshot {
  return { nodeName, nodeId: 'node:' + nodeName, durationMs, children, inputs: {}, outputs: {}, warnings: [] };
}

describe('execution profile', () => {
  it('compares peers, excludes nested durations and retains the playback index', () => {
    const profile = executionProfile([step('light', 1), step('prep', 8, [step('scale', 7)]), step('model', 3)]);
    expect(profile.total).toBe(12);
    expect(profile.rows.map(row => row.heat)).toEqual(['low', 'high', 'medium']);
    expect(profile.byId.get('node:prep')).toMatchObject({ index: 1, share: 8 / 12 });
    expect(profile.byId.has('node:scale')).toBe(false);
  });
  it('avoids a false hotspot when the clock cannot distinguish the steps', () => {
    expect(executionProfile([step('a', 0)]).rows[0]).toMatchObject({ heat: 'none', share: 0 });
    expect(executionProfile([]).total).toBe(0);
  });
});
