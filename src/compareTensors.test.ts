// The runtime verification comparison: strings match exactly, a null (missing)
// only a null; NaN only NaN.
import { describe, expect, test } from 'vitest';
import type { TensorData } from '@openmle/omle';
import { compareTensors } from './runtimeVerification.ts';

const strs = (data: (string | null)[]): TensorData =>
  ({ dtype: 'STRING', shape: [data.length], data } as TensorData);
const f64 = (data: number[]): TensorData =>
  ({ dtype: 'FLOAT64', shape: [data.length], data: Float64Array.from(data) } as TensorData);

describe('compareTensors', () => {
  test('strings match exactly', () => {
    expect(compareTensors(strs(['a', 'b']), strs(['a', 'b']), 1e-6, 1e-6, 'y').pass).toBe(true);
    expect(compareTensors(strs(['a', 'b']), strs(['a', 'c']), 1e-6, 1e-6, 'y').pass).toBe(false);
  });

  test('a null string matches only a null, not ""', () => {
    expect(compareTensors(strs([null]), strs([null]), 0, 0, 'y').pass).toBe(true);
    expect(compareTensors(strs([null]), strs(['']), 0, 0, 'y').pass).toBe(false);
  });

  test('NaN matches only NaN', () => {
    expect(compareTensors(f64([NaN, 1]), f64([NaN, 1]), 1e-6, 0, 'y').pass).toBe(true);
    expect(compareTensors(f64([NaN]), f64([0]), 1e-6, 0, 'y').pass).toBe(false);
    expect(compareTensors(f64([1.0000001]), f64([1]), 1e-6, 0, 'y').pass).toBe(true);
  });
});

test('accepts single columns as vectors and reports other shape mismatches', () => {
  const vector = f64([1, 2]);
  const column = { ...vector, shape: [2, 1] };
  expect(compareTensors(vector, column, 0, 0, 'y').pass).toBe(true);
  expect(compareTensors(vector, { ...vector, shape: [1, 2] }, 0, 0, 'y').pass).toBe(false);
  expect(compareTensors(vector, f64([1]), 0, 0, 'y').pass).toBe(false);
});

test('infinities must match exactly', () => {
  expect(compareTensors(f64([Infinity]), f64([Infinity]), 0, 0, 'y').pass).toBe(true);
  expect(compareTensors(f64([1]), f64([Infinity]), 0, 0, 'y').pass).toBe(false);
});
