import { describe, expect, test, vi } from 'vitest';
import { Engine, validateInputs, type OMLEModel, type VerificationCase } from '@openmle/omle';
import { createVerifier, totalInferenceMs, verificationInputJson } from './runtimeVerification.ts';
import { formatDuration } from './components/shared/formatDuration.ts';

const batch: VerificationCase = { inputs: [{ id: 'input' }], expected_outputs: [{ id: 'expected' }] };

function example(): OMLEModel {
  const type = { dtype: 'FLOAT64' as const, shape: [3, 1] };
  return {
    inputs: [{ name: 'x', type: { dtype: 'FLOAT64', shape: [-1] } }],
    outputs: [{ name: 'y' }],
    nodes: [{ name: 'fill', op: 'Imputer', inputs: [{ name: { value: 'x' } }],
      outputs: [{ name: 'y' }], attributes: [{ name: 'fill_value', f64: 9 }] }],
    verification: {
      cases: [batch],
      tolerance: { atol: { double_value: 0.1 }, rtol: { double_value: 0.01 } },
    },
    tensor_entries: [
      { id: 'input', dense: { type, float64_data: [100.7, NaN, 3] } },
      { id: 'expected', dense: { type, float64_data: [100, 9, 3] } },
      { id: 'wrong', dense: { type, float64_data: [100, 5, 3] } },
    ],
  };
}

describe('JavaScript runtime verification', () => {
  test('keeps status and timing on success and reports only values beyond the case tolerance', () => {
    const verify = createVerifier(example());
    expect(verify(batch)).toEqual({ status: 'pass', durationMs: expect.any(Number) });
    const result = verify({ ...batch, expected_outputs: [{ id: 'wrong' }] });
    expect(result.status).toBe('fail');
    if (result.status !== 'fail') throw new Error('Expected a mismatch');
    expect(result.diffs).toHaveLength(1);
    expect(result.diffs[0].mismatches).toEqual([
      { index: 1, actual: 9, expected: 5, error: 4, tolerance: expect.closeTo(0.15) },
    ]);
  });

  test('reports unavailable references separately and continues with the next case', () => {
    const verify = createVerifier(example());
    expect(verify({ ...batch, inputs: [{ id: 'missing' }] })).toMatchObject({ status: 'error', canDebug: false });
    expect(verify({ ...batch, expected_outputs: [] })).toMatchObject({ status: 'error', canDebug: true });
    expect(verify({ ...batch, expected_outputs: [{ id: 'missing' }] })).toMatchObject({ status: 'error' });
    expect(verify(batch)).toEqual({ status: 'pass', durationMs: expect.any(Number) });
  });

  test('sums only inference time, including mismatches, and distinguishes unstarted cases from zero time', () => {
    const verify = createVerifier(example());
    const skipped = verify({ ...batch, inputs: [{ id: 'missing' }] });
    expect(totalInferenceMs([skipped])).toBeNull();
    const clock = vi.spyOn(performance, 'now')
      .mockReturnValueOnce(10).mockReturnValueOnce(10.25)
      .mockReturnValueOnce(100).mockReturnValueOnce(102)
      .mockReturnValueOnce(120).mockReturnValueOnce(120);
    try {
      const pass = verify(batch);
      const fail = verify({ ...batch, expected_outputs: [{ id: 'wrong' }] });
      expect(pass.durationMs).toBe(0.25);
      expect(fail.durationMs).toBe(2);
      expect(totalInferenceMs([skipped, pass, fail])).toBe(2.25);
      expect(totalInferenceMs([verify(batch)])).toBe(0);
    } finally {
      clock.mockRestore();
    }
  });

  test('formats inference times using the same units as Debug', () => {
    expect(formatDuration(0.25)).toBe('250 µs');
    expect(formatDuration(1)).toBe('1.00 ms');
    expect(formatDuration(1250)).toBe('1.25 s');
  });

  test('reports engine errors with the original case available to Debug', () => {
    const model = example();
    model.nodes = [{ name: 'unknown', op: 'NoSuchOperation', outputs: [{ name: 'y' }] }];
    expect(createVerifier(model)(batch)).toMatchObject({ status: 'error', canDebug: true });
  });

  test('replays a column batch with its missing value intact in Debug', () => {
    const model = example();
    const input = JSON.parse(verificationInputJson(model, batch));
    expect(validateInputs(model, input).issues).toEqual([]);
    expect(input.x.shape).toEqual([3]);
    const replay = new Engine(model).runWithSteps(input);
    expect([...replay.output.y.data]).toEqual([100.7, 9, 3]);
  });
});
