// omle.functions 0.3's string and regular-expression functions, as the
// registry defines them (Spark's semantics): positions and lengths in code
// points, a null argument giving a null result (NaN; the empty string for a
// string result). omle-runtime's expression evaluator computes the same.

import { compile, eachMatch } from './regex_dialect.js';
import { TITLE_EXCEPTIONS } from './unicode_classes.js';

type Value = number | string | null;

const isNull = (v: Value) => v === null || (typeof v === 'number' && Number.isNaN(v));
const cps = (s: string) => Array.from(s);
const bool = (c: boolean) => (c ? 1 : 0);

/** The string functions' names, with whether each gives a string. */
export const STRING_FUNCTIONS: ReadonlyMap<string, boolean> = new Map([
  ['regex_replace', true], ['regex_extract', true], ['regex_split_part', true],
  ['lpad', true], ['rpad', true], ['translate', true], ['initcap', true],
  ['regex_matches', false], ['like', false], ['find', false],
  ['starts_with', false], ['ends_with', false], ['contains', false],
  // omle.functions 0.3
  ['reverse', true], ['chr', true], ['substring_index', true],
  ['ascii', false], ['octet_length', false], ['levenshtein', false],
  ['regex_count', false], ['regex_find', false],
]);

/** substring_index, as SQL's: the next occurrence is searched for one code
 *  point after (from the left) or before (from the right) the previous one's
 *  start, so occurrences may overlap. */
function substringIndex(x: string, delim: string, count: number): string {
  const s = cps(x), d = cps(delim);
  if (count === 0 || d.length === 0) return '';
  const at = (i: number) => i + d.length <= s.length && d.every((c, k) => s[i + k] === c);
  let found = 0;
  if (count > 0) {
    for (let i = 0; i + d.length <= s.length; i++)
      if (at(i) && ++found === count) return s.slice(0, i).join('');
    return x;
  }
  for (let i = s.length - d.length; i >= 0; i--)
    if (at(i) && ++found === -count) return s.slice(i + d.length).join('');
  return x;
}

/** The edit distance over code points. */
function levenshtein(a: string[], b: string[]): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return row[b.length]!;
}

/** regex_replace's replacement: $n a group's text (empty if it took no
 *  part), $$ a $, anything else itself. */
function expand(rep: string, m: RegExpExecArray): string {
  let out = '';
  const r = cps(rep);
  for (let k = 0; k < r.length; k++) {
    const next = r[k + 1];
    if (r[k] === '$' && next !== undefined) {
      if (next === '$') { out += '$'; k++; continue; }
      if (/[0-9]/.test(next)) { out += m[Number(next)] ?? ''; k++; continue; }
    }
    out += r[k];
  }
  return out;
}

/** SQL LIKE: % any run, _ any one, \ the next literally; a lone trailing \
 *  matches nothing. */
function like(s: string, pattern: string): boolean {
  type Tok = { kind: 'lit' | 'one' | 'any'; c?: string };
  const tok: Tok[] = [];
  const p = cps(pattern);
  for (let k = 0; k < p.length; k++) {
    if (p[k] === '\\') {
      if (k + 1 >= p.length) return false;
      tok.push({ kind: 'lit', c: p[++k] });
    } else if (p[k] === '%') tok.push({ kind: 'any' });
    else if (p[k] === '_') tok.push({ kind: 'one' });
    else tok.push({ kind: 'lit', c: p[k] });
  }
  const t = cps(s);
  let i = 0, j = 0, star = -1, mark = 0;
  while (i < t.length) {
    const tk = tok[j];
    if (tk && (tk.kind === 'one' || (tk.kind === 'lit' && tk.c === t[i]))) { i++; j++; }
    else if (tk && tk.kind === 'any') { star = j++; mark = i; }
    else if (star >= 0) { j = star + 1; i = ++mark; }
    else return false;
  }
  while (tok[j]?.kind === 'any') j++;
  return j === tok.length;
}

function pad(x: string, len: number, with_: string, left: boolean): string {
  if (!(len > 0)) return '';
  const xs = cps(x);
  const n = Math.floor(len);
  if (xs.length >= n) return xs.slice(0, n).join('');
  const ps = cps(with_);
  if (!ps.length) return x;
  const fill: string[] = [];
  for (let k = 0; fill.length < n - xs.length; k++) fill.push(ps[k % ps.length]!);
  return left ? fill.join('') + x : x + fill.join('');
}

/** The one-code-point title case, as omle-runtime's table has it. */
function title(c: string): string {
  const code = c.codePointAt(0)!;
  const t = TITLE_EXCEPTIONS.get(code);
  if (t !== undefined) return String.fromCodePoint(t);
  const u = c.toUpperCase();
  return cps(u).length === 1 ? u : c;
}

/** Evaluate one of STRING_FUNCTIONS on its argument values. */
export function stringFunction(fn: string, a: Value[]): Value {
  const stringResult = STRING_FUNCTIONS.get(fn)!;
  if (a.some(isNull)) return stringResult ? null : NaN;
  const s = (i: number) => String(a[i]);
  const n = (i: number) => Number(a[i]);
  switch (fn) {
    case 'regex_matches': {
      const { re } = compile(s(1));
      re.lastIndex = 0;
      return bool(re.test(s(0)));
    }
    case 'regex_replace': {
      const { re } = compile(s(1));
      const x = s(0);
      let out = '', last = 0;
      eachMatch(re, x, m => {
        out += x.slice(last, m.index) + expand(s(2), m);
        last = m.index + m[0].length;
      });
      return out + x.slice(last);
    }
    case 'regex_extract': {
      const { re } = compile(s(1));
      re.lastIndex = 0;
      const m = re.exec(s(0));
      const g = Math.trunc(n(2));
      return m && g >= 0 ? m[g] ?? '' : '';
    }
    case 'regex_split_part': {
      // Java 8's Pattern.split with limit -1: every part, empty ones too,
      // except one an empty match at the very start would make.
      const { re } = compile(s(1));
      const x = s(0);
      const parts: string[] = [];
      let last = 0;
      eachMatch(re, x, m => {
        if (m.index === 0 && m[0].length === 0) return;
        parts.push(x.slice(last, m.index));
        last = m.index + m[0].length;
      });
      parts.push(x.slice(last));
      let k = Math.trunc(n(2));
      if (k < 0) k += parts.length;
      return k >= 0 && k < parts.length ? parts[k]! : '';
    }
    case 'reverse': return cps(s(0)).reverse().join('');
    case 'chr': {
      const v = n(0);
      if (!Number.isInteger(v) || v < 0 || v > 0x10ffff || (v >= 0xd800 && v <= 0xdfff)) return null;
      return String.fromCodePoint(v);
    }
    case 'substring_index': return substringIndex(s(0), s(1), Math.trunc(n(2)));
    case 'ascii': { const c = s(0).codePointAt(0); return c === undefined ? 0 : c; }
    case 'octet_length': return new TextEncoder().encode(s(0)).length;
    case 'levenshtein': return levenshtein(cps(s(0)), cps(s(1)));
    case 'regex_count': {
      const { re } = compile(s(1));
      let count = 0;
      eachMatch(re, s(0), () => { count++; });
      return count;
    }
    case 'regex_find': {
      const { re } = compile(s(1));
      re.lastIndex = 0;
      const m = re.exec(s(0));
      return m ? cps(s(0).slice(0, m.index)).length : -1;
    }
    case 'like': return bool(like(s(0), s(1)));
    case 'find': {
      const xs = cps(s(0)), ys = cps(s(1));
      const from = Math.max(0, Math.trunc(n(2)));
      if (!ys.length) return Math.min(from, xs.length);
      for (let k = from; k + ys.length <= xs.length; k++)
        if (ys.every((c, j) => xs[k + j] === c)) return k;
      return -1;
    }
    case 'starts_with': return bool(s(0).startsWith(s(1)));
    case 'ends_with': return bool(s(0).endsWith(s(1)));
    case 'contains': return bool(s(0).includes(s(1)));
    case 'lpad': return pad(s(0), n(1), s(2), true);
    case 'rpad': return pad(s(0), n(1), s(2), false);
    case 'translate': {
      const from = cps(s(1)), to = cps(s(2));
      return cps(s(0)).map(c => {
        const at = from.indexOf(c);                 // its first occurrence
        return at < 0 ? c : at < to.length ? to[at]! : '';
      }).join('');
    }
    case 'initcap': {
      const x = cps(s(0).toLowerCase());
      return x.map((c, k) => (c !== ' ' && (k === 0 || x[k - 1] === ' ') ? title(c) : c)).join('');
    }
    default:
      throw new Error(`expression: function '${fn}' is not implemented`);
  }
}
