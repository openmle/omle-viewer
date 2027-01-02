// Row errors: the same model and cases as omle-runtime's
// python/tests/test_row_errors.py, so the two engines agree.

import { formatExpression } from '../../../src/expression_text.js';
import { describe, test, expect } from 'vitest';
import { Engine } from '../../../src/engine/executor.js';
import { RowError } from '../../../src/engine/row_errors.js';
import type { Expression, OMLEModel } from '../../../src/ir.js';

const lit = (v: number | string): Expression =>
  ({ literal: typeof v === 'string' ? { string_value: v } : { double_value: v } });
const ref = (name: string): Expression => ({ ref: { value: name } } as Expression);
const fn = (name: string, ...args: Expression[]): Expression =>
  ({ apply: { function: `omle.functions.${name}`, arguments: args } });
const derive = (name: string, src: string[], expr: Expression) => ({
  name: `n_${name}`, domain: 'omle.core', op: 'Derive', inputs: src.map(s => ({ name: { value: s } })),
  outputs: [{ name }], attributes: [{ name: 'expr', expr: formatExpression(expr) }] });

function model(policy: Record<string, string>): OMLEModel {
  const neg = fn('less_than', ref('x'), lit(0));
  return {
    metadata: { format_version: '0.8.0', name: 'row_errors' },
    operator_imports: [{ namespace: 'omle.feature', version: '0.5' }, { namespace: 'omle.core', version: '0.2' }],
    function_imports: [{ namespace: 'omle.functions', version: '0.3' }],
    inputs: [{ name: 's', type: { dtype: 'STRING', shape: [-1] } }, { name: 'x', type: { dtype: 'FLOAT64', shape: [-1] } }],
    outputs: ['code', 'code10', 'checked', 'guarded', 'first', 'sname'].map(name => ({ name })),
    nodes: [
      { name: 'enc', domain: 'omle.feature', op: 'OrdinalEncoder', inputs: [{ name: { value: 's' } }],
        outputs: [{ name: 'code' }],
        attributes: [
          { name: 'categories', tensor: { type: { dtype: 'STRING', shape: [2] }, string_data: ['a', 'b'] } },
          { name: 'category_offsets', tensor: { type: { dtype: 'INT64', shape: [2] }, int64_data: [0, 2] } },
          ...Object.entries(policy).map(([name, s]) => ({ name, s }))] },
      derive('code10', ['code'], fn('mul', ref('code'), lit(10))),
      derive('checked', ['x'], fn('error_if', neg, lit('x is negative'), ref('x'))),
      derive('guarded', ['x'], fn('if', neg, lit(0),
        fn('error_if', fn('greater_than', ref('x'), lit(100)), lit('x is over 100'), ref('x')))),
      derive('first', ['x'], fn('coalesce', ref('x'), fn('error_if', lit(1), lit('x is null'), lit(0)))),
      derive('sname', ['s'], fn('error_if', fn('equal', ref('s'), lit('b')), lit('s is b'), ref('s'))),
    ],
  } as unknown as OMLEModel;
}

const INPUTS = { s: ['a', 'zzz', null, 'b'], x: [1, -2, 150, NaN] };
const col = (td: { data: ArrayLike<unknown> }) => Array.from(td.data as ArrayLike<unknown>);

describe('row errors', () => {
  test('run throws the first row in error', () => {
    const engine = new Engine(model({ on_unknown: 'error' }));
    expect(() => engine.run(INPUTS)).toThrow(RowError);
    // Row 1 is in error at code (enc) and at checked; the first in row, then
    // output, order is reported, as omle-runtime does.
    try { engine.run(INPUTS); } catch (e) {
      expect((e as RowError).report).toMatchObject({ row: 1, output: 'checked', node: 'n_checked' });
      expect((e as RowError).message).toBe("omle: row 1: node 'n_checked': x is negative (output 'checked')");
    }
    const codeOnly = new Engine({ ...model({ on_unknown: 'error' }), outputs: [{ name: 'code' }] } as OMLEModel);
    expect(() => codeOnly.run(INPUTS)).toThrow(/row 1: node 'enc': the value 'zzz' is not a known category/);
  });

  test('runRows nulls the rows in error and reports them', () => {
    const { outputs, errors } = new Engine(model({ on_unknown: 'error', on_missing: 'error' })).runRows(INPUTS);
    expect(col(outputs.code!)).toEqual([0, NaN, NaN, 1]);
    expect(col(outputs.code10!)).toEqual([0, NaN, NaN, 10]);
    const by = new Map(errors.map(e => [`${e.row}:${e.output}`, e]));
    expect(by.get('1:code')?.node).toBe('enc');
    expect(by.get('2:code')?.reason).toMatch(/missing/);
    expect(by.get('1:code10')?.node).toBe('enc');
    expect(col(outputs.checked!)).toEqual([1, NaN, 150, NaN]);
    expect(by.get('1:checked')?.reason).toBe('x is negative');
    expect(by.has('3:checked')).toBe(false);                  // a null condition is no error
    expect(col(outputs.guarded!)).toEqual([1, 0, NaN, NaN]);
    expect(by.get('2:guarded')?.reason).toBe('x is over 100');
    expect(by.has('1:guarded')).toBe(false);                  // the branch if does not take
    expect(col(outputs.first!)).toEqual([1, -2, 150, NaN]);
    expect(errors.filter(e => e.output === 'first').map(e => e.row)).toEqual([3]);
    // Row 2's input string is null, and so is its result, as omle-runtime's.
    expect(col(outputs.sname!)).toEqual(['a', 'zzz', null, null]);
    expect(by.get('3:sname')?.reason).toBe('s is b');
    expect(errors.map(e => e.row)).toEqual([...errors.map(e => e.row)].sort((a, b) => a - b));
  });

  test('without a policy nothing is raised', () => {
    const { outputs, errors } = new Engine(model({})).runRows({ s: ['a', 'zzz'], x: [1, 2] });
    expect(errors).toEqual([]);
    expect(col(outputs.code!)).toEqual([0, NaN]);
  });
});
