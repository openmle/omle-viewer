// The expression syntax (omle docs/expression-syntax.md): text to tree and
// back, the twin of omle's omle/ir/expression_text.py and omle-runtime's
// src/expression_text.cpp; all three run omle's
// tests/expression_syntax/cases.json.
//
// A model stores an expression as text (Attribute.expr, DefineFunction.body).
// fromJSON / fromProtoBinary parse each (readExpressions); the engine, the
// validator and the viewer read the trees through exprTree / bodyTree.

import type { Expression, OMLEModel, Scalar } from './ir.js';
import { FUNCTION_NAMESPACES } from './registry_names.js';

const STD = 'omle.functions';

export class ExpressionSyntaxError extends Error {
  constructor(readonly reason: string, readonly line: number, readonly column: number) {
    super(`${line}:${column}: ${reason}`);
    this.name = 'ExpressionSyntaxError';
  }
}

// ── Function names (section 5) ────────────────────────────────────────────────

/** What a bare function name can mean: the model's own functions, then the
 *  imported function namespaces'. */
export class FunctionScope {
  constructor(readonly local: ReadonlySet<string> = new Set(),
              readonly namespaces: readonly string[] = [STD]) {}

  static ofModel(model: Pick<OMLEModel, 'function_imports' | 'functions'> | undefined): FunctionScope {
    const ns = (model?.function_imports ?? []).map(i => i.namespace ?? '').filter(Boolean);
    const local = new Set((model?.functions ?? []).map(f => f.name ?? '').filter(Boolean));
    return new FunctionScope(local, ns.length ? ns : [STD]);
  }

  candidates(name: string): string[] {
    return this.namespaces.filter(ns => FUNCTION_NAMESPACES[ns]?.includes(name)).map(ns => `${ns}.${name}`);
  }

  resolve(name: string): string | undefined {
    if (this.local.has(name)) return name;
    const c = this.candidates(name);
    return c.length === 1 ? c[0] : undefined;
  }

  short(stored: string): string {
    if (this.local.has(stored)) return stored;
    const bare = stored.slice(stored.lastIndexOf('.') + 1);
    return stored.includes('.') && this.resolve(bare) === stored ? bare : stored;
  }

  canonical(stored: string): string {
    if (stored.includes('.') || this.local.has(stored)) return stored;
    return this.resolve(stored) ?? stored;
  }
}

// ── Lexer (section 2) ─────────────────────────────────────────────────────────

type Kind = 'num' | 'str' | 'name' | 'qname' | 'kw' | 'op' | 'end';
interface Tok {
  kind: Kind; text: string; line: number; col: number;
  num?: { kind: 'int' | 'f32' | 'f64'; value: number; big?: bigint };
}

const KEYWORDS = new Set(['AND', 'OR', 'NOT', 'IN', 'TRUE', 'FALSE', 'NAN', 'INFINITY', 'NANF', 'INFINITYF']);
const BARE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';
const isIdentStart = (c: string | undefined) => c !== undefined && /^[A-Za-z_]$/.test(c);
const isIdent = (c: string | undefined) => c !== undefined && /^[A-Za-z0-9_]$/.test(c);
const INT64_MIN = -(2n ** 63n), INT64_MAX = 2n ** 63n - 1n;

function lex(text: string): Tok[] {
  const cps = Array.from(text);                    // code points: columns count these
  const n = cps.length;
  const toks: Tok[] = [];
  let i = 0, line = 1, col = 1;
  const err = (m: string) => new ExpressionSyntaxError(m, line, col);
  const advance = (from: number, to: number) => {
    for (let k = from; k < to; k++) { if (cps[k] === '\n') { line++; col = 1; } else col++; }
  };
  while (i < n) {
    const c = cps[i]!;
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n') { advance(i, i + 1); i++; continue; }
    const at = { line, col };
    if (c === "'" || c === '`') {
      let j = i + 1, buf = '';
      for (;;) {
        if (j >= n) throw err(c === "'" ? 'unterminated string' : 'unterminated quoted name');
        if (cps[j] === c) {
          if (cps[j + 1] === c) { buf += c; j += 2; continue; }
          break;
        }
        buf += cps[j++];
      }
      if (c === '`' && !buf) throw err('empty quoted name');
      toks.push({ kind: c === "'" ? 'str' : 'qname', text: buf, ...at });
      advance(i, j + 1);
      i = j + 1;
      continue;
    }
    if (c === '"')
      throw err("double quotes are not name quotes: quote a name with `backticks`, a string with 'single quotes'");
    if (isDigit(c) || (c === '.' && isDigit(cps[i + 1]))) {
      let j = i, float = false;
      while (isDigit(cps[j])) j++;
      if (cps[j] === '.') { float = true; j++; while (isDigit(cps[j])) j++; }
      if (cps[j] === 'e' || cps[j] === 'E') {
        let k = j + 1;
        if (cps[k] === '+' || cps[k] === '-') k++;
        if (isDigit(cps[k])) { float = true; j = k; while (isDigit(cps[j])) j++; }
      }
      const digits = cps.slice(i, j).join('');
      const f32 = cps[j] === 'f' || cps[j] === 'F';
      if (f32) j++;
      if (isIdent(cps[j])) throw err(`unexpected '${cps[j]}' after the number '${cps.slice(i, j).join('')}'`);
      const num: Tok['num'] = f32 ? { kind: 'f32', value: Math.fround(parseFloat(digits)) }
        : float ? { kind: 'f64', value: parseFloat(digits) }
        : { kind: 'int', value: 0, big: BigInt(digits) };
      toks.push({ kind: 'num', text: cps.slice(i, j).join(''), ...at, num });
      advance(i, j);
      i = j;
      continue;
    }
    if (isIdentStart(c)) {
      let j = i + 1;
      while (isIdent(cps[j])) j++;
      if (j < n && cps[j]!.codePointAt(0)! >= 0x80)
        throw new ExpressionSyntaxError(`unexpected '${cps[j]}'`, line, col + (j - i));
      const word = cps.slice(i, j).join('');
      const up = word.toUpperCase();
      if (up === 'NAN' || up === 'NANF' || up === 'INFINITY' || up === 'INFINITYF') {
        const v = up.startsWith('NAN') ? NaN : Infinity;
        toks.push({ kind: 'num', text: word, ...at, num: { kind: up.endsWith('F') ? 'f32' : 'f64', value: v } });
      } else if (KEYWORDS.has(up)) {
        toks.push({ kind: 'kw', text: up, ...at });
      } else {
        toks.push({ kind: 'name', text: word, ...at });
      }
      advance(i, j);
      i = j;
      continue;
    }
    if (c.codePointAt(0)! >= 0x80) throw err(`unexpected '${c}'`);
    const two = c + (cps[i + 1] ?? '');
    if (['<=', '>=', '!=', '<>', '=='].includes(two)) {
      toks.push({ kind: 'op', text: two, ...at });
      advance(i, i + 2);
      i += 2;
      continue;
    }
    if ('+-*/%=<>(),.'.includes(c)) {
      toks.push({ kind: 'op', text: c, ...at });
      advance(i, i + 1);
      i++;
      continue;
    }
    throw err(`unexpected character '${c}'`);
  }
  toks.push({ kind: 'end', text: '', line, col });
  return toks;
}

// ── Parser (section 3) ────────────────────────────────────────────────────────

const BINARY: Record<string, string> = {
  '+': 'add', '-': 'sub', '*': 'mul', '/': 'div', '%': 'mod', '=': 'equal', '==': 'equal',
  '!=': 'not_equal', '<>': 'not_equal', '<': 'less_than', '<=': 'less_or_equal',
  '>': 'greater_than', '>=': 'greater_or_equal',
};
const COMPARISONS = new Set(['=', '==', '!=', '<>', '<', '<=', '>', '>=']);

class Parser {
  private readonly toks: Tok[];
  private k = 0;
  constructor(text: string, private readonly scope: FunctionScope) { this.toks = lex(text); }

  private get tok(): Tok { return this.toks[this.k]!; }
  private peek(ahead = 1): Tok { return this.toks[Math.min(this.k + ahead, this.toks.length - 1)]!; }
  private next(): Tok { return this.toks[this.k++]!; }
  private err(m: string, t: Tok = this.tok) { return new ExpressionSyntaxError(m, t.line, t.col); }
  private isOp(...s: string[]) { return this.tok.kind === 'op' && s.includes(this.tok.text); }
  private isKw(...s: string[]) { return this.tok.kind === 'kw' && s.includes(this.tok.text); }

  private expect(sign: string, opened?: Tok) {
    if (this.isOp(sign)) { this.next(); return; }
    let m = `expected '${sign}'`;
    if (opened) m += ` to close '${opened.text}' at ${opened.line}:${opened.col}`;
    m += this.tok.kind === 'end' ? ', found the end of the text' : `, found '${this.tok.text}'`;
    throw this.err(m);
  }

  private static call(fn: string, ...args: Expression[]): Expression {
    return { apply: { function: `${STD}.${fn}`, arguments: args } };
  }

  private atEnd(): boolean { return this.tok.kind === 'end'; }

  top(): Expression {
    if (this.atEnd()) throw this.err('empty expression');
    const e = this.or();
    if (!this.atEnd()) throw this.err(`unexpected '${this.tok.text}'`);
    return e;
  }

  private or(): Expression {
    let e = this.and();
    while (this.isKw('OR')) { this.next(); e = Parser.call('or', e, this.and()); }
    return e;
  }
  private and(): Expression {
    let e = this.not();
    while (this.isKw('AND')) { this.next(); e = Parser.call('and', e, this.not()); }
    return e;
  }
  private not(): Expression {
    if (this.isKw('NOT')) { this.next(); return Parser.call('not', this.not()); }
    return this.comparison();
  }
  private comparison(): Expression {
    let e = this.additive();
    if (this.tok.kind === 'op' && COMPARISONS.has(this.tok.text)) {
      const op = this.next().text;
      e = Parser.call(BINARY[op]!, e, this.additive());
    } else if (this.isKw('IN') || (this.isKw('NOT') && this.peek().kind === 'kw' && this.peek().text === 'IN')) {
      const negate = this.isKw('NOT');
      if (negate) this.next();
      this.next();
      const opened = this.tok;
      this.expect('(');
      const items = [this.or()];
      while (this.isOp(',')) { this.next(); items.push(this.or()); }
      this.expect(')', opened);
      e = Parser.call(negate ? 'not_in' : 'in', e, ...items);
    }
    if ((this.tok.kind === 'op' && COMPARISONS.has(this.tok.text)) || this.isKw('IN'))
      throw this.err('comparisons do not chain: parenthesize one of them');
    return e;
  }
  private additive(): Expression {
    let e = this.term();
    while (this.isOp('+', '-')) { const op = this.next().text; e = Parser.call(BINARY[op]!, e, this.term()); }
    return e;
  }
  private term(): Expression {
    let e = this.unary();
    while (this.isOp('*', '/', '%')) { const op = this.next().text; e = Parser.call(BINARY[op]!, e, this.unary()); }
    return e;
  }
  private unary(): Expression {
    if (this.isOp('-')) {
      const minus = this.next();
      if (this.tok.kind === 'num') return { literal: this.number(this.next(), true, minus) };
      return Parser.call('neg', this.unary());
    }
    if (this.isOp('+')) throw this.err("there is no unary '+'");
    return this.primary();
  }
  private number(t: Tok, negative = false, at?: Tok): Scalar {
    const n = t.num!;
    if (n.kind === 'int') {
      const v = negative ? -n.big! : n.big!;
      if (v < INT64_MIN || v > INT64_MAX)
        throw this.err(`the integer ${negative ? '-' : ''}${t.text} is outside int64`, at ?? t);
      return { int_value: Number(v) };
    }
    const v = negative ? -n.value : n.value;
    return n.kind === 'f32' ? { float_value: v } : { double_value: v };
  }
  private primary(): Expression {
    const t = this.tok;
    if (t.kind === 'num') { this.next(); return { literal: this.number(t) }; }
    if (t.kind === 'str') { this.next(); return { literal: { string_value: t.text } }; }
    if (this.isKw('TRUE', 'FALSE')) { this.next(); return { literal: { bool_value: t.text === 'TRUE' } }; }
    if (this.isOp('(')) { this.next(); const e = this.or(); this.expect(')', t); return e; }
    if (t.kind === 'name' || t.kind === 'qname') {
      const parts = [this.next()];
      while (this.isOp('.') && (this.peek().kind === 'name' || this.peek().kind === 'qname')) {
        this.next();
        parts.push(this.next());
      }
      if (this.isOp('(')) return this.callOf(parts);
      if (parts.length > 2)
        throw this.err(`'${parts.map(p => p.text).join('.')}' is not a name: a reference is a value or value.field; quote a name that holds a dot`, parts[0]);
      return parts.length === 2 ? { ref: { value: parts[0]!.text, field: parts[1]!.text } }
        : { ref: { value: parts[0]!.text } };
    }
    if (t.kind === 'end') throw this.err('expected an operand, found the end of the text');
    throw this.err(`expected an operand, found '${t.text}'`);
  }
  private callOf(parts: Tok[]): Expression {
    const opened = this.next();
    const args: Expression[] = [];
    if (!this.isOp(')')) {
      args.push(this.or());
      while (this.isOp(',')) { this.next(); args.push(this.or()); }
    }
    this.expect(')', opened);
    let name: string;
    if (parts.length > 1) {
      name = parts.map(p => p.text).join('.');
    } else {
      const bare = parts[0]!.text;
      const r = this.scope.resolve(bare);
      if (r === undefined) {
        const c = this.scope.candidates(bare);
        if (c.length) throw this.err(`function '${bare}' is in more than one imported namespace (${c.join(', ')}): qualify it`, parts[0]);
        throw this.err(`unknown function '${bare}'`, parts[0]);
      }
      name = r;
    }
    return { apply: { function: name, arguments: args } };
  }
}

/** The tree text means. Throws ExpressionSyntaxError. */
export function parseExpression(text: string, scope: FunctionScope = new FunctionScope()): Expression {
  return new Parser(text, scope).top();
}

// ── Formatter ─────────────────────────────────────────────────────────────────

const OR = 1, AND = 2, NOT = 3, CMP = 4, ADD = 5, MUL = 6, UNARY = 7, PRIMARY = 8;
const OPERATOR_OF: Record<string, [string, number]> = {
  or: ['OR', OR], and: ['AND', AND], equal: ['=', CMP], not_equal: ['!=', CMP], less_than: ['<', CMP],
  less_or_equal: ['<=', CMP], greater_than: ['>', CMP], greater_or_equal: ['>=', CMP],
  add: ['+', ADD], sub: ['-', ADD], mul: ['*', MUL], div: ['/', MUL], mod: ['%', MUL],
};

function nameText(n: string): string {
  return BARE.test(n) && !KEYWORDS.has(n.toUpperCase()) ? n : '`' + n.replace(/`/g, '``') + '`';
}

/** x in the fewest significant digits that read back, laid out as section 2.6
 *  says (Python's repr of a float). */
function layout(x: number, f32: boolean): string {
  let s = '';
  for (let p = 1; p <= (f32 ? 9 : 17); p++) {
    s = x.toExponential(p - 1);
    const y = parseFloat(s);
    if (f32 ? Math.fround(y) === x : y === x) break;
  }
  const [mant, exp] = s.split('e') as [string, string];
  const sign = mant.startsWith('-') ? '-' : '';
  const ds = mant.replace('-', '').replace('.', '').replace(/0+$/, '') || '0';
  const k = parseInt(exp, 10);
  if (k >= -4 && k < 16) {
    if (k >= 0) {
      const whole = ds.slice(0, k + 1).padEnd(k + 1, '0');
      return `${sign}${whole}.${ds.slice(k + 1) || '0'}`;
    }
    return `${sign}0.${'0'.repeat(-k - 1)}${ds}`;
  }
  const m = ds[0] + (ds.length > 1 ? '.' + ds.slice(1) : '');
  return `${sign}${m}e${k < 0 ? '-' : '+'}${String(Math.abs(k)).padStart(2, '0')}`;
}

function literalText(s: Scalar): string {
  if (s.bool_value !== undefined) return s.bool_value ? 'TRUE' : 'FALSE';
  // A number beyond 2^53 is not every int64 (omle.js holds int_value as a
  // number): written as the exact value it holds.
  if (s.int_value !== undefined) return BigInt(Math.trunc(Number(s.int_value))).toString();
  if (s.string_value !== undefined) return "'" + s.string_value.replace(/'/g, "''") + "'";
  const f32 = s.float_value !== undefined;
  const x = Number(f32 ? s.float_value : s.double_value ?? 0);
  const suffix = f32 ? 'f' : '';
  if (Number.isNaN(x)) return 'NAN' + suffix;
  if (!Number.isFinite(x)) return (x < 0 ? '-' : '') + 'INFINITY' + suffix;
  if (x === 0) return (Object.is(x, -0) ? '-0.0' : '0.0') + suffix;
  return layout(f32 ? Math.fround(x) : x, f32) + suffix;
}

class Formatter {
  constructor(private readonly scope: FunctionScope) {}

  private std(fn: string): string | undefined {
    const c = this.scope.canonical(fn);
    return c.startsWith(STD + '.') ? c.slice(STD.length + 1) : undefined;
  }

  fmt(e: Expression): [string, number] {
    if (e.literal) return [literalText(e.literal), PRIMARY];
    if (e.ref) {
      const v = nameText(e.ref.value ?? '');
      return [e.ref.field ? `${v}.${nameText(e.ref.field)}` : v, PRIMARY];
    }
    if (!e.apply) throw new Error('an Expression with no literal, ref or apply');
    const args = e.apply.arguments ?? [];
    const fn = e.apply.function ?? '';
    const std = this.std(fn);
    if (std !== undefined && OPERATOR_OF[std] && args.length === 2) {
      const [sign, level] = OPERATOR_OF[std]!;
      const left = level === CMP ? this.wrap(args[0]!, lv => lv <= CMP) : this.wrap(args[0]!, lv => lv < level);
      const right = level === CMP ? this.wrap(args[1]!, lv => lv <= CMP) : this.wrap(args[1]!, lv => lv <= level);
      return [`${left} ${sign} ${right}`, level];
    }
    if (std === 'neg' && args.length === 1) {
      const x = args[0]!;
      const [t, lv] = this.fmt(x);
      const paren = x.literal !== undefined || lv < UNARY || (x.apply !== undefined && this.std(x.apply.function ?? '') === 'neg');
      return [paren ? `-(${t})` : `-${t}`, UNARY];
    }
    if (std === 'not' && args.length === 1) return ['NOT ' + this.wrap(args[0]!, lv => lv < NOT), NOT];
    if ((std === 'in' || std === 'not_in') && args.length >= 2) {
      const x = this.wrap(args[0]!, lv => lv <= CMP);
      return [`${x} ${std === 'not_in' ? 'NOT IN' : 'IN'} (${args.slice(1).map(a => this.fmt(a)[0]).join(', ')})`, CMP];
    }
    const name = this.scope.short(fn);
    const written = name.includes('.') && !this.scope.local.has(name)
      ? name.split('.').map(nameText).join('.') : nameText(name);
    return [`${written}(${args.map(a => this.fmt(a)[0]).join(', ')})`, PRIMARY];
  }

  private wrap(e: Expression, needs: (lv: number) => boolean): string {
    const [t, lv] = this.fmt(e);
    return needs(lv) ? `(${t})` : t;
  }
}

/** The canonical text of expr. */
export function formatExpression(expr: Expression, scope: FunctionScope = new FunctionScope()): string {
  return new Formatter(scope).fmt(expr)[0];
}

// ── Models: each expression's tree, beside its text ──────────────────────────

interface Parsed { text: unknown; scope: FunctionScope; tree?: Expression; error?: Error }
const parsed = new WeakMap<object, Parsed>();

function parseHeld(holder: object, text: unknown, scope: FunctionScope): Parsed {
  const held = parsed.get(holder);
  if (held && held.text === text && held.scope === scope) return held;
  let entry: Parsed;
  if (typeof text !== 'string') {
    // A 0.7 JSON document held the tree under "expr": not text (rule 12.12).
    entry = { text, scope, error: new Error(`an expression is text in the expression syntax (format 0.8), not ${text === null ? 'null' : typeof text}`) };
  } else {
    try {
      entry = { text, scope, tree: parseExpression(text, scope) };
    } catch (e) {
      if (!(e instanceof ExpressionSyntaxError)) throw e;
      entry = { text, scope, error: e };
    }
  }
  parsed.set(holder, entry);
  return entry;
}

// The scope each model's expressions were read against (readExpressions), so
// a call to one of its own functions resolves.
const scopes = new WeakMap<object, FunctionScope>();
const DEFAULT_SCOPE = new FunctionScope();

/** The tree of an attribute's expression (Attribute.expr), parsed once;
 *  undefined when it has none or it does not parse (expressionError). */
export function exprTree(attr: { expr?: unknown }): Expression | undefined {
  if (attr.expr === undefined) return undefined;
  return parseHeld(attr, attr.expr, scopes.get(attr) ?? parsed.get(attr)?.scope ?? DEFAULT_SCOPE).tree;
}

/** The tree of a function's body (DefineFunction.body). */
export function bodyTree(fn: { body?: unknown }): Expression | undefined {
  if (fn.body === undefined) return undefined;
  return parseHeld(fn, fn.body, scopes.get(fn) ?? parsed.get(fn)?.scope ?? DEFAULT_SCOPE).tree;
}

/** Why an expression's text did not give a tree (rule 12.12), if it did not. */
export function expressionError(holder: { expr?: unknown } | { body?: unknown }): Error | undefined {
  const text = 'expr' in holder ? holder.expr : (holder as { body?: unknown }).body;
  if (text === undefined) return undefined;
  return parseHeld(holder, text, scopes.get(holder) ?? parsed.get(holder)?.scope ?? DEFAULT_SCOPE).error;
}

type Holder = Record<string, unknown>;

function eachNode(nodes: unknown, f: (node: Holder) => void): void {
  for (const node of (nodes as Holder[] | undefined) ?? []) {
    f(node);
    const comp = node['composite'] as Holder | undefined;
    if (comp) eachNode(comp['nodes'], f);
  }
}

/** A copy of node (to, made with structuredClone) gets the originals' trees,
 *  copied too, and their scopes, node by node, composites included: a pass
 *  that rewrites a copy's references leaves the original's alone. */
export function carryExpressions(from: unknown, to: unknown): void {
  const f = from as Holder, t = to as Holder;
  const fa = (f['attributes'] as Holder[] | undefined) ?? [], ta = (t['attributes'] as Holder[] | undefined) ?? [];
  for (let k = 0; k < fa.length && k < ta.length; k++) {
    const held = parsed.get(fa[k]!);
    if (!held) continue;
    parsed.set(ta[k]!, { ...held, tree: held.tree && structuredClone(held.tree) });
    scopes.set(ta[k]!, held.scope);
  }
  const fc = (f['composite'] as Holder | undefined)?.['nodes'] as unknown[] | undefined;
  const tc = (t['composite'] as Holder | undefined)?.['nodes'] as unknown[] | undefined;
  for (let k = 0; fc && tc && k < fc.length && k < tc.length; k++) carryExpressions(fc[k], tc[k]);
}

/** Parse a model's expressions against its function imports and its own
 *  functions (their trees: exprTree, bodyTree). fromJSON, the engine and the
 *  validator call it; it is idempotent. */
export function readExpressions(model: OMLEModel): OMLEModel {
  const scope = FunctionScope.ofModel(model);
  eachNode(model.nodes, node => {
    for (const a of (node['attributes'] as Holder[] | undefined) ?? [])
      if (a['expr'] !== undefined) { scopes.set(a, scope); parseHeld(a, a['expr'], scope); }
  });
  for (const fn of (model.functions ?? []) as unknown as Holder[])
    if (fn['body'] !== undefined) { scopes.set(fn, scope); parseHeld(fn, fn['body'], scope); }
  return model;
}
