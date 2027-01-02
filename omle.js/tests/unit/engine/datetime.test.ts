// omle.functions' date and time functions. The same cases, with the same
// expected values (Python's datetime's), are in omle-runtime's
// tests/test_expression_eval.cpp (Dates.*), so the two engines agree.

import { formatExpression } from '../../../src/expression_text.js';
import { describe, test, expect } from 'vitest';
import { evalExpr } from '../../../src/engine/functions.js';
import { temporalInput } from '../../../src/engine/datetime.js';
import type { TensorData } from '../../../src/engine/ops.js';
import type { Expression } from '../../../src/ir.js';

const lit = (v: number | string): Expression =>
  ({ literal: typeof v === 'string' ? { string_value: v } : { double_value: v } });
const app = (fn: string, ...args: Expression[]): Expression =>
  ({ apply: { function: `omle.functions.${fn}`, arguments: args } });
const ref = (name: string): Expression => ({ ref: { value: name } } as Expression);

/** fn(x, ...rest) on each of xs, x a DATE ('D') or TIMESTAMP ('T') column. */
function col(fn: string, xs: number[], kind: 'D' | 'T', ...rest: (number | string)[]): number[] {
  const ns = new Map<string, TensorData>([
    ['x', { dtype: kind === 'D' ? 'DATE' : 'TIMESTAMP', shape: [xs.length], data: Float64Array.from(xs) }]]);
  return xs.map((_, r) => Number(evalExpr(app(fn, ref('x'), ...rest.map(lit)), r, ns)));
}
const f = (fn: string, ...args: (number | string)[]) => Number(evalExpr(app(fn, ...args.map(lit)), 0, new Map()));

const DAYS = [19782, 0, -1, 18630, 11322, -135080];

describe('the parts of a date', () => {
  test('year … week_of_year', () => {
    expect(col('year', DAYS, 'D')).toEqual([2024, 1970, 1969, 2021, 2000, 1600]);
    expect(col('quarter', DAYS, 'D')).toEqual([1, 1, 4, 1, 4, 1]);
    expect(col('month', DAYS, 'D')).toEqual([2, 1, 12, 1, 12, 3]);
    expect(col('day', DAYS, 'D')).toEqual([29, 1, 31, 3, 31, 1]);
    expect(col('day_of_week', DAYS, 'D')).toEqual([4, 4, 3, 7, 7, 3]);
    expect(col('day_of_year', DAYS, 'D')).toEqual([60, 1, 365, 3, 366, 61]);
    expect(col('week_of_year', DAYS, 'D')).toEqual([9, 1, 1, 53, 52, 9]);
  });
});

describe('the parts of a timestamp, in a zone', () => {
  const TS = [1709249415250, -1];
  test('UTC and +05:30', () => {
    expect(col('day', TS, 'T')).toEqual([29, 31]);
    expect(col('hour', TS, 'T')).toEqual([23, 23]);
    expect(col('minute', TS, 'T')).toEqual([30, 59]);
    expect(col('second', TS, 'T')).toEqual([15, 59]);
    expect(col('month', TS, 'T', '+05:30')).toEqual([3, 1]);
    expect(col('hour', TS, 'T', '+05:30')).toEqual([5, 5]);
    expect(col('minute', TS, 'T', '+05:30')).toEqual([0, 29]);
    expect(col('to_date', TS, 'T', '+05:30')).toEqual([19783, 0]);
    expect(col('to_date', TS, 'T')).toEqual([19782, -1]);
  });
  test('a number with no kind is an error', () => {
    expect(() => f('hour', 1)).toThrow(/DATE or TIMESTAMP/);
  });
});

describe('arithmetic', () => {
  const D = [19753, 19782];  // 2024-01-31, 2024-02-29
  test('months, days, truncation', () => {
    expect(col('add_months', D, 'D', 1)).toEqual([19782, 19811]);
    expect(col('add_months', D, 'D', -13)).toEqual([19357, 19386]);
    expect(col('date_add', D, 'D', -31)).toEqual([19722, 19751]);
    expect(col('last_day', D, 'D')).toEqual([19753, 19782]);
    expect(col('date_trunc', D, 'D', 'month')).toEqual([19723, 19754]);
    expect(col('date_trunc', D, 'D', 'week')).toEqual([19751, 19779]);
    expect(col('date_trunc', D, 'D', 'quarter')).toEqual([19723, 19723]);
    expect(col('to_timestamp', D, 'D', '-08:00')).toEqual(D.map(d => d * 86400000 + 8 * 3600000));
    expect(col('date_trunc', [1709249415250], 'T', 'hour', '+05:30')).toEqual([1709249415250 - 15250]);
  });
  test('months_between', () => {
    const ns = new Map<string, TensorData>([
      ['e', { dtype: 'DATE', shape: [2], data: Float64Array.from([19813, 19797]) }],
      ['s', { dtype: 'DATE', shape: [2], data: Float64Array.from([19782, 19782]) }]]);
    const m = [0, 1].map(r => Number(evalExpr(app('months_between', ref('e'), ref('s')), r, ns)));
    expect(m[0]).toBe(1);
    expect(m[1]).toBeCloseTo(1 - 14 / 31, 15);
  });
  test('make_date and from_unix_seconds', () => {
    expect(f('make_date', 2024, 2, 29)).toBe(19782);
    expect(f('make_date', 2023, 2, 29)).toBeNaN();
    expect(f('from_unix_seconds', 1.001)).toBe(1001);
    expect(f('from_unix_seconds', -0.0005)).toBe(-1);
  });
});

describe('parsing', () => {
  const date = (s: string, p?: string) => (p === undefined ? f('parse_date', s) : f('parse_date', s, p));
  const ts = (s: string, p: string, z: string) => f('parse_timestamp', s, p, z);
  test('parse_date', () => {
    expect([date('2024-02-29'), date(' 2024-2-9 '), date('2024'), date('2024-02-29T10:00:00Z')])
      .toEqual([19782, 19762, 19723, 19782]);
    expect([date('29/02/24', 'dd/MM/yy'), date('2024.2.9', 'yyyy.M.d')]).toEqual([19782, 19762]);
    for (const bad of ['2023-02-29', '2024-13-01', '24-01-01', '2024-01-01x', '2024/01/01', ''])
      expect(date(bad), bad).toBeNaN();
    expect(date('2024-1-05', 'yyyy-MM-dd')).toBeNaN();
  });
  test('parse_timestamp', () => {
    expect(ts('2024-02-29 23:30:15.25', '', 'UTC')).toBe(1709249415250);
    expect(ts('2024-03-01T05:00:15.250+05:30', '', 'UTC')).toBe(1709249415250);
    expect(ts('2024-03-01 05:00:15.250', '', '+05:30')).toBe(1709249415250);
    expect(ts('2024-03-01 05:00:15.2509', '', '+05:30')).toBe(1709249415250);
    expect(ts('01/03/2024 05:00:15.250 +05:30', 'dd/MM/yyyy HH:mm:ss.SSS XXX', 'UTC')).toBe(1709249415250);
    expect(ts("20240301 0500 o'clock", "yyyyMMdd HHmm 'o''clock'", '+05:30')).toBe(1709249400000);
    expect(ts('2024-03-01 24:00', '', 'UTC')).toBeNaN();
    expect(() => f('parse_date', 'x', 'yyyy-MM-dd E')).toThrow(/not in the dialect/);
  });
});

describe('inputs', () => {
  test('Date objects become days or milliseconds', () => {
    const raw = [new Date(Date.UTC(2024, 1, 29, 23, 30, 15, 250)), null];
    const td: TensorData = { dtype: 'FLOAT64', shape: [2], data: new Float64Array(2) };
    expect(Array.from(temporalInput(td, raw, 'D').data as Float64Array)).toEqual([19782, NaN]);
    expect(Array.from(temporalInput(td, raw, 'T').data as Float64Array)).toEqual([1709249415250, NaN]);
    expect(temporalInput(td, [1, 2], 'D').dtype).toBe('DATE');
  });
});

describe('validation (rule 12.10)', async () => {
  const { validate } = await import('../../../src/validate.js');
  const model = (expr: Expression) => ({
    metadata: { format_version: '0.8.0', name: 't' },
    operator_imports: [{ namespace: 'omle.core', version: '0.2' }],
    function_imports: [{ namespace: 'omle.functions', version: '0.3' }],
    inputs: [{ name: 'd', type: { dtype: 'DATE', shape: [-1] } }],
    outputs: [{ name: 'y' }],
    nodes: [{ name: 'n', domain: 'omle.core', op: 'Derive', inputs: [{ name: { value: 'd' } }],
              outputs: [{ name: 'y' }], attributes: [{ name: 'expr', expr: formatExpression(expr) }] }],
  });
  const messages = (expr: Expression) =>
    validate(model(expr) as never).issues.map((i: { message: string }) => i.message).filter(m => m.includes('12.10'));
  test('valid zones, patterns and units pass', () => {
    expect(messages(app('year', ref('d'), lit('+05:30')))).toEqual([]);
    expect(messages(app('date_trunc', ref('d'), lit('week')))).toEqual([]);
    expect(messages(app('parse_timestamp', ref('d'), lit("yyyy-MM-dd'T'HH:mm"), lit('UTC')))).toEqual([]);
  });
  test('what is outside them', () => {
    expect(messages(app('year', ref('d'), lit('America/Los_Angeles')))).toHaveLength(1);
    expect(messages(app('date_trunc', ref('d'), lit('decade')))).toHaveLength(1);
    expect(messages(app('parse_date', ref('d'), lit('yyyy-MM-dd E')))).toHaveLength(1);
  });
});

describe('the ISO forms and fractions as Spark reads them (omle-runtime: Dates.IsoFormsAndFractions)', () => {
  const ts = (s: string, p = '') => f('parse_timestamp', s, p, 'UTC');
  const date = (s: string) => f('parse_date', s);
  test('timestamps', () => {
    expect([ts('2024-01-05 10'), ts('2024-01-05T1'), ts('2024-01-05 10:00:00.')])
      .toEqual([1704448800000, 1704416400000, 1704448800000]);
    expect([ts('2024-01-05 10:00:00 +05:30'), ts('2024-01-05 10:00:00\t+05:30'), ts('2024-01-05 10:00:00 UTC'),
            ts('2024-01-05 10:00:00.5 +05:30'), ts('2024-01-05 10:00:00.Z'), ts('2024-01-05 10:00:00 +5'),
            ts('2024-01-05 10:00:00 +0530')])
      .toEqual([1704429000000, 1704429000000, 1704448800000, 1704429000500, 1704448800000, 1704430800000,
                1704429000000]);
    for (const bad of ['2024-01-05 10:', '2024-01-05 10:00Z', '2024-01-05 10:00 +05:30', '2024-01-05 10Z',
                       '2024-01-05 10:00:00 x', '2024-01-05 garbage'])
      expect(ts(bad), bad).toBeNaN();
  });
  test('dates', () => {
    for (const ok of ['2024-01-05 garbage', '2024-01-05T', ' 2024-01-05 x ', '2024-01-05  x', '2024-01-05 10:00 +05:30'])
      expect(date(ok), ok).toBe(19727);
    for (const bad of ['2024-01-05x', '2024-01 x', '2024 x', '2024-01-05\tx', '2024-02-30 x'])
      expect(date(bad), bad).toBeNaN();
  });
  test('a fraction of 1 to as many digits as S letters', () => {
    expect([ts('10:00:00.1', 'HH:mm:ss.SS'), ts('10:00:00.12', 'HH:mm:ss.SS'), ts('10000012', 'HHmmssSSS'),
            ts('10:00:00.123456789', 'HH:mm:ss.SSSSSSSSS')]).toEqual([36000100, 36000120, 36000120, 36000123]);
    expect(ts('10:00:00.123', 'HH:mm:ss.SS')).toBeNaN();
    expect(ts('10:00:00.', 'HH:mm:ss.SSS')).toBeNaN();
  });
});
