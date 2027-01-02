// User-defined functions (DefineFunction): omle's shared cases
// (tests/define_function/cases.json; a copy, checked against omle's when it is
// checked out alongside), which omle-runtime runs too. A call is its body,
// each parameter the argument's value: also in strings, in a branch case_when
// does not take, and for row errors raised in a body.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

import { Engine } from '../../src/engine/executor.js';
import { fromJSON } from '../../src/io.js';
import { validate } from '../../src/validate.js';

interface Fn { name: string; parameters: string[]; body: string }
interface Case {
  name: string; functions: Fn[]; expr: string; dtype?: string;
  inputs?: Record<string, (number | string)[]>; want?: (number | string)[]; row_errors?: number[];
  rule?: string;
}
const fixture = new URL('./fixtures/define_function_cases.json', import.meta.url);
const CASES = JSON.parse(readFileSync(fixture, 'utf8')) as { valid: Case[]; invalid: Case[] };

const value = (v: number | string) => (v === 'NaN' ? NaN : v);

function model(c: Case) {
  const dtype = c.dtype ?? 'FLOAT64';
  return fromJSON({
    metadata: { name: 'm', format_version: '0.8.0' },
    operator_imports: [{ namespace: 'omle.core', version: '0.5' }],
    function_imports: [{ namespace: 'omle.functions', version: '0.3' }],
    inputs: ['x', 'y'].map(name => ({ name, type: { dtype, shape: [-1] } })),
    outputs: [{ name: 'out' }],
    functions: c.functions.map(f => ({
      name: f.name, parameters: f.parameters.map(name => ({ name, data_type: dtype })),
      result_data_type: dtype, body: f.body })),
    nodes: [{ name: 'd', domain: 'omle.core', op: 'Derive',
      inputs: [{ name: { value: 'x' } }, { name: { value: 'y' } }],
      outputs: [{ name: 'out' }], attributes: [{ name: 'expr', expr: c.expr }] }],
  });
}

describe('DefineFunction', () => {
  test("the cases are omle's, when omle is checked out alongside", () => {
    const omle = new URL('../../../../omle/tests/define_function/cases.json', import.meta.url);
    if (!existsSync(omle)) return;
    expect(readFileSync(fixture, 'utf8')).toBe(readFileSync(omle, 'utf8'));
  });

  for (const c of CASES.valid)
    test(c.name, () => {
      const m = model(c);
      expect(validate(m).valid).toBe(true);
      const inputs = Object.fromEntries(Object.entries(c.inputs!).map(([k, vs]) => [k, vs.map(value)]));
      const { outputs, errors } = new Engine(m).runRows(inputs as never);
      const got = Array.from(outputs['out']!.data as ArrayLike<number | string>);
      c.want!.map(value).forEach((w, k) => {
        if (typeof w === 'number' && Number.isNaN(w)) expect(got[k]).toBeNaN();
        else expect(got[k]).toBe(w);                  // exact: float32 results included
      });
      expect(errors.map(e => e.row)).toEqual(c.row_errors ?? []);
    });

  for (const c of CASES.invalid)
    test(`${c.name} (rule ${c.rule})`, () => {
      const messages = validate(model(c)).issues.filter(i => i.severity === 'error').map(i => i.message);
      expect(messages.some(m => m.includes(`rule ${c.rule}`))).toBe(true);
    });
});
