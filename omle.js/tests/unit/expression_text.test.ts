// The expression syntax (omle docs/expression-syntax.md): omle's shared test
// vectors, models whose expressions are text (format 0.8) or trees (0.7), and
// omle.functions 0.3's case_when, between, nullif, greatest and least.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

import { Engine } from '../../src/engine/executor.js';
import {
  ExpressionSyntaxError, FunctionScope, exprTree, formatExpression, parseExpression,
} from '../../src/expression_text.js';
import { fromJSON, toJSON } from '../../src/io.js';
import type { Expression } from '../../src/ir.js';
import { validate } from '../../src/validate.js';

const fixture = new URL('./fixtures/expression_syntax_cases.json', import.meta.url);
const CASES = JSON.parse(readFileSync(fixture, 'utf8')) as {
  cases: { text: string; tree?: unknown; canonical?: string; error?: { line: number; column: number } }[];
};

/** A tree as the vectors write it: floats special as in protobuf JSON, no
 *  empty argument list (omle's Expression.to_dict). */
function plain(e: unknown): unknown {
  if (typeof e === 'number') {
    if (Number.isNaN(e)) return 'NaN';
    if (!Number.isFinite(e)) return e > 0 ? 'Infinity' : '-Infinity';
    if (Object.is(e, -0)) return '-0';
    return e;
  }
  if (Array.isArray(e)) return e.map(plain);
  if (e && typeof e === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(e)) {
      if (Array.isArray(v) && v.length === 0) continue;
      // a reference without a field: omle writes the bare name
      if (k === 'ref' && v && typeof v === 'object' && !(v as { field?: string }).field) {
        out[k] = (v as { value: string }).value;
        continue;
      }
      out[k] = plain(v);
    }
    return out;
  }
  return e;
}

/** omle writes a float32 literal's value as the double it is. */
const tree = (e: Expression) => plain(e);

describe('the shared vectors', () => {
  test("are omle's, when omle is checked out alongside", () => {
    const omle = new URL('../../../../omle/tests/expression_syntax/cases.json', import.meta.url);
    if (!existsSync(omle)) return;
    expect(readFileSync(fixture, 'utf8')).toBe(readFileSync(omle, 'utf8'));
  });

  for (const c of CASES.cases.filter(c => c.tree))
    test(`parses ${JSON.stringify(c.text)}`, () => {
      const e = parseExpression(c.text);
      expect(tree(e)).toEqual(c.tree);
      // omle.js holds an integer literal as a number: past 2^53 it is not
      // exact, so its text is not the vector's.
      const inexact = /^-?\d{16,}$/.test(c.text.trim());
      if (!inexact) expect(formatExpression(e)).toBe(c.canonical);
      expect(tree(parseExpression(c.canonical!))).toEqual(c.tree);
    });

  for (const c of CASES.cases.filter(c => c.error))
    test(`refuses ${JSON.stringify(c.text)}`, () => {
      let caught: unknown;
      try { parseExpression(c.text); } catch (e) { caught = e; }
      expect(caught).toBeInstanceOf(ExpressionSyntaxError);
      const e = caught as ExpressionSyntaxError;
      expect([e.line, e.column]).toEqual([c.error!.line, c.error!.column]);
    });
});

function doc(expr: unknown, version = '0.8.0', functions: unknown[] = []): Record<string, unknown> {
  return {
    metadata: { name: 'm', format_version: version },
    operator_imports: [{ namespace: 'omle.core', version: '0.5' }],
    function_imports: [{ namespace: 'omle.functions', version: '0.3' }],
    inputs: [{ name: 'x', type: { dtype: 'FLOAT64', shape: [-1] } }, { name: 'y', type: { dtype: 'FLOAT64', shape: [-1] } }],
    outputs: [{ name: 'out' }],
    functions,
    nodes: [{ name: 'd', domain: 'omle.core', op: 'Derive',
      inputs: [{ name: { value: 'x' } }, { name: { value: 'y' } }],
      outputs: [{ name: 'out', type: { dtype: 'FLOAT64', shape: [-1] } }],
      attributes: [{ name: 'expr', expr }] }],
  };
}

function run(expr: string, x: number[], y: number[]): number[] {
  const out = new Engine(fromJSON(doc(expr))).run({ x, y });
  return Array.from(out['out']!.data as ArrayLike<number>);
}

describe('documents', () => {
  test('a 0.8 document stores text, and writes it back', () => {
    const m = fromJSON(doc('ln1p(x) + case_when(x > 1.0, 2.0, 0.0)'));
    expect(validate(m).valid).toBe(true);
    const back = JSON.parse(toJSON(m)) as { nodes: { attributes: Record<string, unknown>[] }[] };
    expect(back.nodes[0]!.attributes[0]).toEqual({ name: 'expr', expr: 'ln1p(x) + case_when(x > 1.0, 2.0, 0.0)' });
  });

  test('a 0.7 model is refused: 0.8 is the oldest readable MINOR', () => {
    const msgs = validate(fromJSON(doc('ln1p(x)', '0.7.0'))).issues.map(i => i.message).join('\n');
    expect(msgs).toContain('0.7.0');
  });

  test('a tree where the text belongs (a 0.7 JSON document) is rule 12.12', () => {
    const msgs = validate(fromJSON(doc(parseExpression('ln1p(x)')))).issues.map(i => i.message).join('\n');
    expect(msgs).toContain('12.12');
    expect(msgs).toContain('not object');
  });

  test('text that does not parse is rule 12.12, at its position, and is kept', () => {
    const m = fromJSON(doc('ln1p(x'));
    const errors = validate(m).issues.filter(i => i.severity === 'error').map(i => i.message);
    expect(errors.some(e => e.includes('1:7') && e.includes('12.12'))).toBe(true);
    expect(toJSON(m)).toContain('"expr":"ln1p(x"');
  });

  test("case_when's arity and conditions (12.13)", () => {
    const msgs = (e: string) => validate(fromJSON(doc(e))).issues.map(i => i.message).join('\n');
    expect(msgs('case_when(x > 1.0, 2.0)')).toContain('12.13');
    expect(msgs('case_when(1.0, 2.0, 0.0)')).toContain('12.13');
    expect(msgs('case_when(x > 1.0, 2.0, x > 0.0, 1.0, 0.0)')).not.toContain('12.13');
  });

  test("a bare name is the model's own function first", () => {
    const fn = { name: 'twice', parameters: [{ name: 'v', data_type: 'FLOAT64' }], result_data_type: 'FLOAT64', body: 'v * 2.0' };
    const m = fromJSON(doc('twice(x) + sqrt(x)', '0.8.0', [fn]));
    const e = exprTree(m.nodes![0]!.attributes![0]!)!;
    expect(e.apply!.arguments![0]!.apply!.function).toBe('twice');
    expect(e.apply!.arguments![1]!.apply!.function).toBe('omle.functions.sqrt');
    expect(formatExpression(e, FunctionScope.ofModel(m))).toBe('twice(x) + sqrt(x)');
    expect(validate(m).valid).toBe(true);
  });
});

describe('the SQL conditionals (omle-runtime: tests/test_expression_text.py)', () => {
  const X = [0.95, 0.75, 0.2, NaN, 5.0], Y = [1.0, 0.75, NaN, 2.0, 7.0];
  const cases: [string, number[]][] = [
    ['case_when(x >= 0.9, 1.0, x >= 0.7, 2.0, 3.0)', [1, 2, 3, 3, 1]],
    ['between(x, 0.5, 1.0)', [1, 1, 0, NaN, 0]],
    ['between(x, y, 10.0)', [0, 1, NaN, NaN, 0]],
    ['nullif(x, y)', [0.95, NaN, 0.2, NaN, 5.0]],
    ['greatest(x, y, 0.5)', [1.0, 0.75, 0.5, 2.0, 7.0]],
    ['least(x, y)', [0.95, 0.75, 0.2, 2.0, 5.0]],
  ];
  for (const [e, want] of cases)
    test(e, () => {
      const got = run(e, X, Y);
      got.forEach((g, i) => (Number.isNaN(want[i]!) ? expect(g).toBeNaN() : expect(g).toBeCloseTo(want[i]!, 12)));
    });
});
