// number_to_string, format_date and CharNGram. The same cases, with the same
// expected values, are in omle-runtime's tests (test_expression_eval.cpp's
// Format.*, test_operators_extended.cpp's CharNGramAsScikitLearn): Java's
// Double.toString (JDK 19+) / Float.toString, DateTimeFormatter, and
// scikit-learn's analyzer="char" / "char_wb".

import { describe, test, expect } from 'vitest';
import { evalExpr } from '../../../src/engine/functions.js';
import { executeCharNGram, executeRegexTokenizer, executeStripAccents } from '../../../src/engine/preprocess.js';
import { Engine } from '../../../src/engine/executor.js';
import type { TensorData } from '../../../src/engine/ops.js';
import type { Expression, Node, OMLEModel } from '../../../src/ir.js';

const lit = (v: number | string): Expression =>
  ({ literal: typeof v === 'string' ? { string_value: v } : { double_value: v } });
const ref = (name: string): Expression => ({ ref: { value: name } } as Expression);
const app = (fn: string, ...args: Expression[]): Expression =>
  ({ apply: { function: `omle.functions.${fn}`, arguments: args } });
const nts = (x: number, style: string) => evalExpr(app('number_to_string', lit(x), lit(style)), 0, new Map());

describe('number_to_string', () => {
  test('java_double', () => {
    const cases: [number, string][] = [
      [1.0, '1.0'], [0.001, '0.001'], [1.0e-4, '1.0E-4'], [1.0e7, '1.0E7'], [9999999.0, '9999999.0'],
      [123456789.0, '1.23456789E8'], [0.1 + 0.2, '0.30000000000000004'], [2e-3, '0.002'], [-0.0, '-0.0'],
      [5e-324, '4.9E-324'], [1.7976931348623157e308, '1.7976931348623157E308'], [1e21, '1.0E21'],
      [100.5, '100.5'], [12345.678, '12345.678'], [1e23, '1.0E23'], [-2.5, '-2.5'], [Infinity, 'Infinity']];
    for (const [x, want] of cases) expect(nts(x, 'java_double'), String(x)).toBe(want);
  });
  test('java_float', () => {
    const cases: [number, string][] = [
      [0.1, '0.1'], [1.0e7, '1.0E7'], [3.4028235e38, '3.4028235E38'], [1.5, '1.5'], [123456.79, '123456.79'],
      [1.0e-5, '1.0E-5'], [-0.0, '-0.0'], [-419025.625, '-419025.62']];   // a tie: the even digit
    for (const [x, want] of cases) expect(nts(x, 'java_float'), String(x)).toBe(want);
  });
});

describe('format_date', () => {
  const ns = new Map<string, TensorData>([
    ['t', { dtype: 'TIMESTAMP', shape: [2], data: Float64Array.from([1709249415250, -1]) }],
    ['d', { dtype: 'DATE', shape: [2], data: Float64Array.from([19782, 0]) }]]);
  const f = (x: string, p: string, z?: string) =>
    [0, 1].map(r => evalExpr(app('format_date', ref(x), lit(p), ...(z ? [lit(z)] : [])), r, ns));
  test('as DateTimeFormatter writes them', () => {
    expect(f('t', 'yyyy-MM-dd HH:mm:ss.SSS')).toEqual(['2024-02-29 23:30:15.250', '1969-12-31 23:59:59.999']);
    expect(f('t', "yyyy-MM-dd'T'HH:mm:ssXXX", '+05:30')).toEqual(['2024-03-01T05:00:15+05:30', '1970-01-01T05:29:59+05:30']);
    expect(f('t', 'd/M/yy H:m:s.S XX')).toEqual(['29/2/24 23:30:15.2 Z', '31/12/69 23:59:59.9 Z']);
    expect(f('d', 'yyyy-MM-dd')).toEqual(['2024-02-29', '1970-01-01']);
    expect(f('d', 'yyyyMMdd HH:mm XXX', '-08:00')).toEqual(['20240229 00:00 -08:00', '19700101 00:00 -08:00']);
    expect(f('t', "HH 'o''clock' SSSSSS")).toEqual(["23 o'clock 250000", "23 o'clock 999000"]);
  });
});

describe('CharNGram', () => {
  const run = (text: string, nMin: number, nMax: number, withinWords: boolean) => {
    const ns = new Map<string, TensorData>([['x', { dtype: 'STRING', shape: [1], data: [text] }]]);
    const node = { name: 'c', domain: 'omle.text', op: 'CharNGram', outputs: [{ name: 'y' }],
      attributes: [{ name: 'n_min', i: nMin }, { name: 'n_max', i: nMax }, { name: 'within_words', b: withinWords }] } as unknown as Node;
    executeCharNGram(node, ['x'], ns, 1);
    return Array.from(ns.get('y')!.data as ArrayLike<string>).filter(t => t !== '');
  };
  test('as scikit-learn makes them', () => {
    expect(run('ab  c\td', 1, 2, false)).toEqual(['a', 'b', ' ', 'c', '\t', 'd', 'ab', 'b ', ' c', 'c\t', '\td']);
    expect(run('ab  c　x', 2, 4, true))
      .toEqual([' a', 'ab', 'b ', ' ab', 'ab ', ' ab ', ' c', 'c ', ' c ', ' x', 'x ', ' x ']);
    expect(run(' hi  ', 1, 1, true)).toEqual([' ', 'h', 'i', ' ']);
    expect(run('ab', 3, 5, false)).toEqual([]);
  });
});

// ── StripAccents, RegexTokenizer's group, the trees' leaf output, haversine ──


describe('StripAccents (omle-runtime: StripAccentsAsScikitLearn)', () => {
  const run = (text: string, mode: string) => {
    const ns = new Map<string, TensorData>([['x', { dtype: 'STRING', shape: [1], data: [text] }]]);
    executeStripAccents({ name: 's', outputs: [{ name: 'y' }], attributes: [{ name: 'mode', s: mode }] } as unknown as Node, ['x'], ns);
    return (ns.get('y')!.data as string[])[0];
  };
  test('as scikit-learn strips them', () => {
    expect(run('ﬁ naïve Straße', 'unicode')).toBe('fi naive Straße');
    expect(run('ﬁ naïve Straße', 'ascii')).toBe('fi naive Strae');
    expect(run('日本 Ω ①', 'unicode')).toBe('日本 Ω 1');
    expect(run('日本 Ω ①', 'ascii')).toBe('  1');
    expect(run('café', 'unicode')).toBe('cafe');
    expect(run('한국', 'unicode')).toBe('한국');
    expect(run('한국', 'ascii')).toBe('');
    expect(run('Ǆ ½ ﬃ', 'ascii')).toBe('DZ 12 ffi');
  });
});

describe("RegexTokenizer's group", () => {
  test('the capturing group is the token, as scikit-learn', () => {
    const ns = new Map<string, TensorData>([['x', { dtype: 'STRING', shape: [1], data: ['a@ b@c d'] }]]);
    executeRegexTokenizer({ name: 't', outputs: [{ name: 'y' }], attributes: [
      { name: 'pattern', s: '(\\w+)@' }, { name: 'gaps', b: false }, { name: 'group', i: 1 }] } as unknown as Node,
    ['x'], ns, 1);
    expect(Array.from(ns.get('y')!.data as string[]).filter(t => t)).toEqual(['a', 'b']);
  });
  test('a group around the whole word run reads \\w as Unicode', () => {
    const ns = new Map<string, TensorData>([['x', { dtype: 'STRING', shape: [1], data: ['Über café x'] }]]);
    executeRegexTokenizer({ name: 't', outputs: [{ name: 'y' }], attributes: [
      { name: 'pattern', s: '(?u)\\b(\\w\\w+)\\b' }, { name: 'gaps', b: false }, { name: 'group', i: 1 }] } as unknown as Node,
    ['x'], ns, 1);
    expect(Array.from(ns.get('y')!.data as string[]).filter(t => t)).toEqual(['über', 'café']);
  });
});

describe('the trees\' leaf output and haversine', () => {
  // x < 0.5 ? (x < 0.2 ? leaf 0 : leaf 1) : leaf 2, a missing x by default_child to node 4
  const tree = {
    num_nodes: 5, node_kind: ['BRANCH', 'BRANCH', 'LEAF', 'LEAF', 'LEAF'],
    split_feature: [0, 0, 0, 0, 0], split_op: ['LESS_THAN', 'LESS_THAN', 'SPLIT_OP_UNSPECIFIED', 'SPLIT_OP_UNSPECIFIED', 'SPLIT_OP_UNSPECIFIED'],
    split_threshold: { tensor: { type: { dtype: 'FLOAT64', shape: [5] }, float64_data: [0.5, 0.2, 0, 0, 0] } },
    children_index: [1, 4, 2, 3], children_offset: [0, 2, 0, 0, 0], children_count: [2, 2, 0, 0, 0],
    default_child: [4, 2, 0, 0, 0],
    leaf_value: { tensor: { type: { dtype: 'FLOAT64', shape: [5] }, float64_data: [0, 0, 10, 20, 30] } },
  };
  const model = (extra: object) => ({
    metadata: { format_version: '0.8.0', name: 'leaf' },
    operator_imports: [{ namespace: 'omle.ml', version: '0.5' }],
    inputs: [{ name: 'X', type: { dtype: 'FLOAT64', shape: [-1, 1] } }],
    outputs: [{ name: 'y' }, { name: 'leaf' }], ...extra,
  } as unknown as OMLEModel);
  test('the leaves numbered in preorder', () => {
    const m = model({ nodes: [{ name: 'dt', domain: 'omle.ml', op: 'Tree', inputs: [{ name: { value: 'X' } }],
      outputs: [{ name: 'y', role: 'PREDICTION' }, { name: 'leaf', role: 'TRANSFORMED_VALUE' }],
      tree: { task_type: 'REGRESSION', ...tree } }] });
    const out = new Engine(m).run({ X: [[0.1], [0.3], [0.9], [NaN]] });
    expect(Array.from(out.y!.data as Float64Array)).toEqual([10, 20, 30, 30]);
    expect(Array.from(out.leaf!.data as Float64Array)).toEqual([0, 1, 2, 2]);
  });
  test('haversine is the great-circle distance scikit-learn computes', () => {
    const m = {
      metadata: { format_version: '0.8.0', name: 'knn' },
      operator_imports: [{ namespace: 'omle.ml', version: '0.5' }],
      inputs: [{ name: 'X', type: { dtype: 'FLOAT64', shape: [-1, 2] } }],
      outputs: [{ name: 'y' }],
      nodes: [{ name: 'knn', domain: 'omle.ml', op: 'KNN', inputs: [{ name: { value: 'X' } }],
        outputs: [{ name: 'y', role: 'PREDICTION' }], attributes: [
          { name: 'train_features', tensor: { type: { dtype: 'FLOAT64', shape: [2, 2] }, float64_data: [0.69, -1.25, 1.1, 0.4] } },
          { name: 'train_targets', tensor: { type: { dtype: 'FLOAT64', shape: [2] }, float64_data: [100, 200] } },
          { name: 'task_type', s: 'regression' }, { name: 'n_neighbors', i: 2 }, { name: 'metric', s: 'haversine' },
          { name: 'weights', s: 'distance' }] }],
    } as unknown as OMLEModel;
    // weights 1/d against scikit-learn's haversine_distances
    const d = [[0.03968125865519341, 0.9715728994327402], [2.190725510557373, 2.2275321235563745]];
    const want = d.map(([a, b]) => (100 / a! + 200 / b!) / (1 / a! + 1 / b!));
    const got = Array.from(new Engine(m).run({ X: [[0.7, -1.2], [-0.3, 2.9]] }).y!.data as Float64Array);
    got.forEach((g, i) => expect(g).toBeCloseTo(want[i]!, 12));
  });
});
