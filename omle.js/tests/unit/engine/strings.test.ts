// omle.functions 0.3's string and regular-expression functions. The same
// cases, with the same expected values (Spark's), are in omle-runtime's
// tests/test_expression_eval.cpp (Regex.*, Functions.LikeFindAndTests,
// Functions.PadTranslateInitcap), so the two engines agree.

import { formatExpression } from '../../../src/expression_text.js';
import { describe, test, expect } from 'vitest';
import { evalExpr } from '../../../src/engine/functions.js';
import { compile, DialectError } from '../../../src/engine/regex_dialect.js';
import { validate } from '../../../src/validate.js';
import type { Expression, OMLEModel } from '../../../src/ir.js';

const lit = (v: number | string): Expression =>
  ({ literal: typeof v === 'string' ? { string_value: v } : { double_value: v } });
const app = (fn: string, ...args: Expression[]): Expression =>
  ({ apply: { function: `omle.functions.${fn}`, arguments: args } });
const f = (fn: string, ...args: (number | string)[]) => evalExpr(app(fn, ...args.map(lit)), 0, new Map());

describe('regex_replace', () => {
  test('empty matches count, one right after a non-empty match too', () => {
    expect(f('regex_replace', 'abc', 'b*', '-')).toBe('-a--c-');
  });
  test('groups, $$, and anything else itself', () => {
    expect(f('regex_replace', 'john@x.com', '(\\w+)@', '$1 at ')).toBe('john at x.com');
    expect(f('regex_replace', 'a1', '(a)(b)?', '[$2|$$|$x]')).toBe('[|$|$x]1');
  });
  test('(?i), and \\w ASCII unless (?u)', () => {
    expect(f('regex_replace', 'AbA', '(?i)a', 'x')).toBe('xbx');
    expect(f('regex_replace', 'über', '\\w+', 'W')).toBe('üW');
    expect(f('regex_replace', 'über', '(?u)\\w+', 'W')).toBe('W');
  });
  test('escapes, repetition and laziness', () => {
    expect(f('regex_replace', 'a.b.c', '\\.', '')).toBe('abc');
    expect(f('regex_replace', 'aaa', 'a{2}', 'x')).toBe('xa');
    expect(f('regex_replace', '<a><b>', '<.+?>', '_')).toBe('__');
  });
});

describe('regex_matches, regex_extract and regex_split_part', () => {
  test('$ matches before a final line feed; \\b and \\s are the dialect\'s', () => {
    expect(f('regex_matches', 'a\n', 'a$')).toBe(1);
    expect(f('regex_matches', 'xa\nb', '^a')).toBe(0);
    expect(f('regex_matches', 'x12', '\\d+')).toBe(1);
    expect(f('regex_matches', 'a b', 'a\\bb')).toBe(0);
    expect(f('regex_matches', 'a b', 'a\\b\\sb')).toBe(1);
    // JavaScript's \s is Unicode whitespace; the dialect's is ASCII.
    expect(f('regex_matches', 'a b', 'a\\sb')).toBe(0);
    expect(f('regex_matches', 'a b', '(?u)a\\sb')).toBe(1);
    // . leaves out line feed alone (JavaScript's also \r).
    expect(f('regex_matches', 'a\rb', 'a.b')).toBe(1);
  });
  test('regex_extract', () => {
    expect(f('regex_extract', '2024-05-06', '(\\d+)-(\\d+)', 2)).toBe('05');
    expect(f('regex_extract', '2024-05-06', '(\\d+)-(\\d+)', 0)).toBe('2024-05');
    expect(f('regex_extract', 'none', '(\\d+)', 1)).toBe('');
    expect(f('regex_extract', 'a', '(a)|(b)', 2)).toBe('');
  });
  test('regex_split_part keeps empty and trailing parts', () => {
    expect(f('regex_split_part', 'a,b,,c,', ',', 2)).toBe('');
    expect(f('regex_split_part', 'a,b,,c,', ',', 3)).toBe('c');
    expect(f('regex_split_part', 'a,b,,c,', ',', -1)).toBe('');
    expect(f('regex_split_part', 'a,b,,c,', ',', -2)).toBe('c');
    expect(f('regex_split_part', 'a,b', ',', 9)).toBe('');
    expect(f('regex_split_part', 'a1b22c', '\\d+', 2)).toBe('c');
    expect(f('regex_split_part', 'abc', '', 0)).toBe('a');
    expect(f('regex_split_part', 'abc', '', -1)).toBe('');
  });
});

describe('like, find, and the string tests', () => {
  test('like', () => {
    expect([f('like', 'abc', 'a%'), f('like', 'abc', 'a_c'), f('like', 'abc', '%b%'), f('like', 'ab', 'a')])
      .toEqual([1, 1, 1, 0]);
    expect([f('like', 'a%c', 'a\\%c'), f('like', 'abc', 'a\\%c'), f('like', 'abc', 'abc\\'), f('like', 'Abc', 'a%')])
      .toEqual([1, 0, 0, 0]);
  });
  test('find counts code points', () => {
    expect([f('find', 'hello', 'l', 0), f('find', 'hello', 'l', 3), f('find', 'hello', 'z', 0)]).toEqual([2, 3, -1]);
    expect([f('find', 'héllo', 'l', 0), f('find', 'abc', '', 5), f('find', 'abc', 'a', -4)]).toEqual([2, 3, 0]);
  });
  test('starts_with, ends_with, contains', () => {
    expect([f('starts_with', 'hello', 'he'), f('starts_with', 'hello', ''), f('ends_with', 'hello', 'lo'),
            f('ends_with', 'lo', 'hello'), f('contains', 'hello', 'ell'), f('contains', 'hello', 'L')])
      .toEqual([1, 1, 1, 0, 1, 0]);
  });
});

describe('lpad, rpad, translate, initcap', () => {
  test('padding and cutting', () => {
    expect([f('lpad', 'hi', 5, 'ab'), f('rpad', 'hi', 5, 'ab'), f('lpad', 'hello', 2, '?'), f('rpad', 'hello', 2, '?')])
      .toEqual(['abahi', 'hiaba', 'he', 'he']);
    expect([f('lpad', 'hi', 5, ''), f('lpad', 'hi', 0, 'x'), f('lpad', 'é', 3, 'à')]).toEqual(['hi', '', 'ààé']);
  });
  test('translate and initcap', () => {
    expect([f('translate', 'hello', 'lo', '0'), f('translate', 'aab', 'aa', 'xy')]).toEqual(['he00', 'xxb']);
    expect([f('initcap', 'hELLO wORLD'), f('initcap', 'a-b  c\td'), f('initcap', 'ǆemal')])
      .toEqual(['Hello World', 'A-b  C\td', 'ǅemal']);
  });
  test('a null argument gives null', () => {
    expect(f('regex_replace', NaN as unknown as string, 'a', 'b')).toBeNull();
    expect(f('contains', 'a', NaN as unknown as string)).toBeNaN();
  });
});

describe('the dialect', () => {
  test('counts groups, and refuses what is outside it', () => {
    expect(compile('(a|b)(?:c)(d)?').groups).toBe(2);
    for (const bad of ['(a)\\1', '(?=a)', 'a*+', 'a**', '[a-[b]]', '[a&&b]', '\\p{L}', '\\v', '[]', '{', '(a', 'a)'])
      expect(() => compile(bad), bad).toThrow(DialectError);
  });
});

describe('validation (rules 12.8, 12.9)', () => {
  const model = (expr: Expression): OMLEModel => ({
    metadata: { format_version: '0.8.0', name: 't' },
    operator_imports: [{ namespace: 'omle.core', version: '0.2' }],
    function_imports: [{ namespace: 'omle.functions', version: '0.3' }],
    inputs: [{ name: 's', type: { dtype: 'STRING', shape: [-1] } }],
    outputs: [{ name: 'y' }],
    nodes: [{ name: 'd', domain: 'omle.core', op: 'Derive', inputs: [{ name: { value: 's' } }],
              outputs: [{ name: 'y' }], attributes: [{ name: 'expr', expr: formatExpression(expr) }] }],
  } as unknown as OMLEModel);
  const ref: Expression = { ref: { value: 's' } } as Expression;
  const issues = (expr: Expression) => validate(model(expr)).issues.map(i => i.message);

  test('a valid pattern passes', () => {
    expect(issues(app('regex_replace', ref, lit('(\\w+)@'), lit('$1')))).not.toContainEqual(expect.stringContaining('rule 12'));
  });
  test('a pattern that is not a literal (12.8)', () => {
    expect(issues(app('regex_matches', ref, ref))).toContainEqual(expect.stringContaining('rule 12.8'));
  });
  test('a pattern outside the dialect (12.9)', () => {
    expect(issues(app('regex_matches', ref, lit('(a)\\1')))).toContainEqual(expect.stringContaining('rule 12.9'));
  });
  test('regex_extract group beyond the groups (12.9)', () => {
    expect(issues(app('regex_extract', ref, lit('(a)'), lit(2)))).toContainEqual(expect.stringContaining('group 2'));
  });
});

describe('cast parses a decimal (the same cases as omle-runtime\'s Functions.CastParsesDecimals)', () => {
  const cast = (x: string) => evalExpr(app('cast', lit(x), lit('FLOAT64')), 0, new Map());
  test('rounding, overflow, underflow and infinities', () => {
    expect([cast('1e400'), cast('-1e-400'), cast('1e-310'), cast('0.1'), cast(' 5. '), cast('+.5e-1')])
      .toEqual([Infinity, -0, 1e-310, 0.1, 5, 0.05]);
    expect([cast('INFINITY'), cast('-inf')]).toEqual([Infinity, -Infinity]);
  });
  test('anything else is null', () => {
    for (const bad of ['nan', '1.5d', '+', '.', '1e', 'e3', '0x1p3', '1 2', ''])
      expect(cast(bad), bad).toBeNaN();
  });
});
