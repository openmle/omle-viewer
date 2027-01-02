// omle.functions 0.3's math and string functions on omle's shared cases
// (tests/functions/cases.json; a copy, checked against omle's when it is
// checked out alongside), which omle-runtime runs too.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

import { Engine } from '../../src/engine/executor.js';
import { fromJSON } from '../../src/io.js';
import { validate } from '../../src/validate.js';

type V = number | string | null;
interface Case { expr: string; inputs: Record<string, V[]>; want: V[] }
const fixture = new URL('./fixtures/functions_0_3_cases.json', import.meta.url);
const CASES = (JSON.parse(readFileSync(fixture, 'utf8')) as { cases: Case[] }).cases;
const num = (v: V) => (v === 'NaN' ? NaN : v === 'Infinity' ? Infinity : v === '-Infinity' ? -Infinity : v);

describe('omle.functions 0.3', () => {
  test("the cases are omle's, when omle is checked out alongside", () => {
    const omle = new URL('../../../../omle/tests/functions/cases.json', import.meta.url);
    if (!existsSync(omle)) return;
    expect(readFileSync(fixture, 'utf8')).toBe(readFileSync(omle, 'utf8'));
  });

  for (const c of CASES)
    test(c.expr, () => {
      const isString = (k: string) => c.inputs[k]!.some(v => typeof v === 'string' && !['NaN', 'Infinity', '-Infinity'].includes(v));
      const names = Object.keys(c.inputs);
      const m = fromJSON({
        metadata: { name: 'm', format_version: '0.8.0' },
        operator_imports: [{ namespace: 'omle.core', version: '0.5' }],
        function_imports: [{ namespace: 'omle.functions', version: '0.3' }],
        inputs: names.map(name => ({ name, type: { dtype: isString(name) ? 'STRING' : 'FLOAT64', shape: [-1] } })),
        outputs: [{ name: 'o' }],
        nodes: [{ name: 'd', domain: 'omle.core', op: 'Derive', inputs: names.map(value => ({ name: { value } })),
          outputs: [{ name: 'o' }], attributes: [{ name: 'expr', expr: c.expr }] }],
      });
      expect(validate(m).valid).toBe(true);
      const inputs = Object.fromEntries(names.map(k => [k, isString(k) ? c.inputs[k] : c.inputs[k]!.map(num)]));
      const got = Array.from(new Engine(m).run(inputs as never)['o']!.data as ArrayLike<V>);
      c.want.forEach((w0, k) => {
        const w = num(w0), g = got[k];
        if (w === null) expect(g).toBeNull();
        else if (typeof w === 'string') expect(g).toBe(w);
        else if (Number.isNaN(w)) expect(g).toBeNaN();
        else if (!Number.isFinite(w)) expect(g).toBe(w);
        // A math function may differ in the last bits (README, Numeric Precision).
        else expect(Math.abs((g as number) - w)).toBeLessThanOrEqual(Math.abs(w) * 1e-14);
      });
    });
});
