// The OMLE regular-expression dialect (the omle spec's docs/README.md,
// Regular Expressions), translated to a JavaScript RegExp.
//
// JavaScript's own syntax means other things in places: its \s is Unicode
// whitespace, its . leaves out \r and the line separators, its $ matches only
// at the very end, and its \p{...} classes are not Python's. So a pattern is
// parsed here, by the grammar omle's validator and omle-runtime use, and
// written out with the dialect's meaning spelled in explicit classes. Matching
// is JavaScript's: leftmost, first alternative, greedy (or lazy) repetition,
// which is the dialect's order. Every RegExp has the u flag, so it works on
// code points.

import { DIGIT_CLASS, SPACE_CLASS, WORD_CLASS } from './unicode_classes.js';

export class DialectError extends Error {}

export interface Compiled {
  /** The translated RegExp, with the g, u and (for (?i)) i flags. */
  re: RegExp;
  /** The pattern's number of capturing groups. */
  groups: number;
}

const META = new Set('\\.^$|?*+()[]{}');
const CONTROL: Record<string, number> = { t: 9, n: 10, r: 13, f: 12 };
const SHORTHAND = new Set('dwsDWS');

const cp = (c: number) => `\\u{${c.toString(16).toUpperCase()}}`;

// The dialect's classes, as RegExp class bodies: ASCII, or with (?u) Python's.
const ASCII_BODY: Record<string, string> = {
  d: `${cp(0x30)}-${cp(0x39)}`,
  w: `${cp(0x30)}-${cp(0x39)}${cp(0x41)}-${cp(0x5a)}${cp(0x5f)}${cp(0x61)}-${cp(0x7a)}`,
  s: [0x20, 0x09, 0x0a, 0x0d, 0x0c, 0x0b].map(cp).join(''),
};
const UNICODE_BODY: Record<string, string> = { d: DIGIT_CLASS, w: WORD_CLASS, s: SPACE_CLASS };

const cache = new Map<string, Compiled>();

/** The RegExp of a pattern in the dialect; a DialectError names what is
 *  outside it. Compiled once per pattern. */
export function compile(pattern: string): Compiled {
  let hit = cache.get(pattern);
  if (!hit) {
    hit = translate(pattern);
    cache.set(pattern, hit);
  }
  return hit;
}

function translate(pattern: string): Compiled {
  let icase = false, unicode = false, body = pattern;
  for (const [prefix, i, u] of [['(?iu)', true, true], ['(?ui)', true, true],
                                ['(?i)', true, false], ['(?u)', false, true]] as const) {
    if (body.startsWith(prefix)) {
      icase = i;
      unicode = u;
      body = body.slice(prefix.length);
      break;
    }
  }
  const p = new Parser(Array.from(body), unicode);
  const source = p.parse();
  return { re: new RegExp(source, icase ? 'giu' : 'gu'), groups: p.groups };
}

class Parser {
  private i = 0;
  groups = 0;
  constructor(private readonly p: string[], private readonly unicode: boolean) {}

  parse(): string {
    const s = this.alternation();
    if (this.i < this.p.length) this.fail('a ) that closes no group');
    return s;
  }

  private fail(why: string): never {
    throw new DialectError(`regular expression: ${why} at position ${this.i}`);
  }
  private peek(k = 0): string | undefined { return this.p[this.i + k]; }

  private body(sh: string): string {
    return (this.unicode ? UNICODE_BODY : ASCII_BODY)[sh.toLowerCase()]!;
  }
  private shorthand(sh: string): string {
    const b = this.body(sh);
    return sh === sh.toLowerCase() ? `[${b}]` : `[^${b}]`;
  }

  private alternation(): string {
    const parts = [this.sequence()];
    while (this.peek() === '|') {
      this.i++;
      parts.push(this.sequence());
    }
    return parts.join('|');
  }

  private sequence(): string {
    let out = '';
    while (this.peek() !== undefined && this.peek() !== '|' && this.peek() !== ')') {
      const [atom, repeatable] = this.atom();
      out += this.quantified(atom, repeatable);
    }
    return out;
  }

  private quantified(atom: string, repeatable: boolean): string {
    const c = this.peek();
    let q: string;
    if (c === '*' || c === '+' || c === '?') {
      this.i++;
      q = c;
    } else if (c === '{') {
      const at = this.i;
      this.i++;
      const lo = this.number();
      if (lo === undefined) { this.i = at; this.fail('a { that is not a repetition'); }
      let hi: number | null = lo;   // null: unbounded
      if (this.peek() === ',') {
        this.i++;
        if (this.peek() === '}') {
          hi = null;
        } else {
          const h = this.number();
          if (h === undefined) { this.i = at; this.fail('a { that is not a repetition'); }
          hi = h;
        }
      }
      if (this.peek() !== '}') { this.i = at; this.fail('a { that is not a repetition'); }
      this.i++;
      if (hi !== null && hi < lo) this.fail('a repetition with its bounds reversed');
      q = `{${lo}${hi === lo ? '' : `,${hi ?? ''}`}}`;
    } else {
      return atom;
    }
    if (!repeatable) this.fail('a repetition of nothing that can repeat');
    if (this.peek() === '?') {
      this.i++;
      q += '?';
    } else if (this.peek() === '+') {
      this.fail('a possessive quantifier');
    }
    const n = this.peek();
    if (n === '*' || n === '+' || n === '?' || n === '{') this.fail('a repetition of a repetition');
    return `(?:${atom})${q}`;
  }

  private number(): number | undefined {
    let digits = '';
    while (this.peek() !== undefined && /[0-9]/.test(this.peek()!)) digits += this.p[this.i++];
    return digits ? Number(digits) : undefined;
  }

  /** [source, whether a quantifier may follow]. */
  private atom(): [string, boolean] {
    const c = this.peek()!;
    if (c === '(') {
      this.i++;
      let open = '(';
      if (this.peek() === '?') {
        if (this.peek(1) !== ':') this.fail('a lookaround, named group or inline flag');
        this.i += 2;
        open = '(?:';
      } else {
        this.groups++;
      }
      const inner = this.alternation();
      if (this.peek() !== ')') this.fail('a group that is not closed');
      this.i++;
      return [`${open}${inner})`, true];
    }
    if (c === '[') return [this.klass(), true];
    if (c === '^') { this.i++; return ['^', false]; }
    if (c === '$') { this.i++; return ['(?=\\n?$)', false]; }  // or before a final \n
    if (c === '.') { this.i++; return ['[^\\n]', true]; }
    if (c === '\\') return this.escape();
    if (c === '*' || c === '+' || c === '?') this.fail('a repetition with nothing before it');
    if (c === ']' || c === '}' || c === '{') this.fail('an unescaped bracket');
    this.i++;
    return [cp(c.codePointAt(0)!), true];
  }

  private escape(): [string, boolean] {
    this.i++;
    const c = this.p[this.i++];
    if (c === undefined) this.fail('a pattern that ends in a lone \\');
    if (c === 'b' || c === 'B') {
      const w = `[${this.body('w')}]`;
      return [c === 'b' ? `(?:(?<=${w})(?!${w})|(?<!${w})(?=${w}))`
                        : `(?:(?<=${w})(?=${w})|(?<!${w})(?!${w}))`, false];
    }
    if (SHORTHAND.has(c)) return [this.shorthand(c), true];
    if (c in CONTROL) return [cp(CONTROL[c]!), true];
    if (META.has(c) || c === '/') return [cp(c.codePointAt(0)!), true];
    this.fail('an escape that is not in the dialect');
  }

  // A class: literal members and positive shorthands in one RegExp class; a
  // negated shorthand (\W in a class) as an alternative of its own.
  private klass(): string {
    this.i++;  // [
    let negate = false;
    if (this.peek() === '^') { this.i++; negate = true; }
    let lits = '', first = true, items = 0;
    const others: string[] = [];
    for (;;) {
      const c = this.peek();
      if (c === undefined) this.fail('a class that is not closed');
      if (c === ']') {
        if (items === 0) this.fail('an empty class');
        this.i++;
        break;
      }
      if (c === '[') this.fail('a [ inside a class');
      if (c === '&' && this.peek(1) === '&') this.fail('&& inside a class');
      if (c === '-' && !first && this.peek(1) !== ']') this.fail('a - that is neither first, last, nor a range');
      const [lo, sh] = this.classChar();
      if (sh) {
        if (sh === sh.toLowerCase()) lits += this.body(sh);
        else others.push(`[^${this.body(sh)}]`);
      } else if (this.peek() === '-' && this.peek(1) !== ']' && this.peek(1) !== undefined) {
        this.i++;
        if (this.peek() === '[') this.fail('a [ inside a class');
        const [hi, sh2] = this.classChar();
        if (sh2) this.fail('a range with a class escape at an end');
        if (hi! < lo!) this.fail('a range with its ends reversed');
        lits += `${cp(lo!)}-${cp(hi!)}`;
      } else {
        lits += cp(lo!);
      }
      first = false;
      items++;
    }
    if (!others.length) return `[${negate ? '^' : ''}${lits}]`;
    const union = `(?:${[...(lits ? [`[${lits}]`] : []), ...others].join('|')})`;
    return negate ? `(?:(?!${union})[\\s\\S])` : union;
  }

  /** [code point, undefined] or [undefined, shorthand letter]. */
  private classChar(): [number | undefined, string | undefined] {
    const c = this.p[this.i++]!;
    if (c !== '\\') return [c.codePointAt(0)!, undefined];
    const e = this.p[this.i++];
    if (e === undefined) this.fail('a pattern that ends in a lone \\');
    if (SHORTHAND.has(e)) return [undefined, e];
    if (e in CONTROL) return [CONTROL[e]!, undefined];
    if (META.has(e) || e === '/' || e === '-') return [e.codePointAt(0)!, undefined];
    this.fail('an escape that is not in the dialect');
  }
}

/** Each match of re in s, scanned left to right: after an empty match the
 *  search goes on one code point later, after a non-empty one where it ended,
 *  as Java's Matcher.find does. */
export function eachMatch(re: RegExp, s: string, f: (m: RegExpExecArray) => void): void {
  re.lastIndex = 0;
  for (;;) {
    const m = re.exec(s);
    if (!m) return;
    f(m);
    const end = m.index + m[0].length;
    if (m[0].length === 0) {
      if (end >= s.length) return;
      re.lastIndex = end + ((s.codePointAt(end) ?? 0) > 0xffff ? 2 : 1);
    } else {
      re.lastIndex = end;
    }
  }
}
