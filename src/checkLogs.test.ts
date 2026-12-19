import { expect, test } from 'vitest';
import { validationLogs, verificationLogs } from './checkLogs.ts';
import { initialState, reducer } from './state.ts';

const valid = { valid: true, errors: [], warnings: [], issues: [] };
const warning = { severity: 'warning' as const, path: 'tensor_entries[2]', message: 'Missing value' };
const pass = { status: 'pass' as const, durationMs: 0.85 };
const error = { status: 'error' as const, message: 'Missing input', durationMs: null, canDebug: false };

test('loading records validation separately, including warnings on a valid model', () => {
  const { logs } = reducer(initialState, {
    type: 'LOAD_MODEL', model: {}, fileName: 'demo.omle',
    validation: { ...valid, issues: [warning], warnings: [warning] },
  });
  expect(logs).toMatchObject([
    { level: 'success', message: 'Loaded demo.omle — 0 nodes, 0 tensors' },
    { level: 'warn', message: 'Validation passed with 1 warning', target: { section: 'validation' } },
    { level: 'warn', message: 'tensor_entries[2] — Missing value', target: { section: 'warning-0' } },
  ]);
});

test('reports every issue with separate Inspector indices for errors and warnings', () => {
  const errors = Array.from({ length: 7 }, (_, i) => ({
    severity: 'error' as const, path: `nodes[${i}]`, message: 'Missing name',
  }));
  const logs = validationLogs({ valid: false, errors, warnings: [warning], issues: [...errors, warning] });
  expect(logs).toHaveLength(9);
  expect(logs[0]).toMatchObject({ level: 'error', message: 'Validation failed — 7 errors, 1 warning' });
  expect(logs[7]).toMatchObject({ message: 'nodes[6] — Missing name', target: { section: 'error-6' } });
  expect(logs[8].target?.section).toBe('warning-0');
});

test('verification skips empty suites and reports only a summary on success', () => {
  expect(verificationLogs([])).toEqual([]);
  expect(verificationLogs([pass])).toMatchObject([
    { level: 'success', message: 'Verification passed — 1/1 case, 850 µs', target: { section: 'verification' } },
  ]);
});

test('summarizes inference time and links mismatches and errors to their cases', () => {
  const diff = {
    name: 'probability', shape: [1], pass: false,
    mismatches: [{ index: 0, expected: 0.8, actual: 0.6, error: 0.2 }],
  };
  const logs = verificationLogs([pass, { status: 'fail', durationMs: 1.15, diffs: [diff] }, error]);
  expect(logs).toMatchObject([
    { level: 'error', message: 'Verification failed — 1/3 cases passed, 1 mismatch, 1 error, 2.00 ms' },
    { message: 'Case 2 — probability exceeded tolerance', target: { kind: 'verification', index: 1 } },
    { message: 'Case 3 — Missing input', target: { kind: 'verification', index: 2 } },
  ]);
  expect(verificationLogs([error])[0].message).toBe('Verification incomplete — 0/1 case passed, 1 error');
});

test('re-runs append results and changing models retires old links and ignores late results', () => {
  const model = {};
  const loaded = reducer(initialState, { type: 'LOAD_MODEL', model, fileName: 'a', validation: valid });
  const done = { type: 'VERIFICATION_COMPLETED' as const, model, results: [pass] };
  const rerun = reducer(reducer(loaded, done), done);
  expect(rerun.logs.map(entry => entry.id)).toEqual([1, 2, 3, 4]);
  expect(rerun.logs[2].message).toEqual(rerun.logs[3].message);
  const next = reducer(rerun, { type: 'LOAD_MODEL', model: {}, fileName: 'b', validation: valid });
  expect(next.logs.filter(log => log.target).map(log => log.message)).toEqual(['Validation passed']);
  expect(reducer(next, done)).toBe(next);
  expect(reducer(next, { type: 'CLEAR_MODEL' }).logs.every(log => !log.target)).toBe(true);
  expect(reducer(next, { type: 'CLEAR_LOGS' }).logs).toEqual([]);
});
