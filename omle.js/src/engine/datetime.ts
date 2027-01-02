// omle.functions' date and time functions (the omle spec's docs/README.md,
// "Dates and Times"): a DATE is days since 1970-01-01, a TIMESTAMP
// milliseconds since 1970-01-01T00:00:00Z, both numbers, NaN the null. The
// calendar is the proleptic Gregorian one, without leap seconds.
// omle-runtime's src/datetime_fns.cpp computes the same, function for
// function.

import type { Expression } from '../ir.js';
import type { TensorData } from './ops.js';

type Value = number | string | null;
type NS = Map<string, TensorData>;
/** 'D': dates (days), 'T': timestamps (milliseconds). */
export type Kind = 'D' | 'T';

const NULL = NaN;
const MS_PER_DAY = 86400000;
const isNull = (v: Value) => v === null || (typeof v === 'number' && Number.isNaN(v));

// ── The calendar (Howard Hinnant's algorithms) ───────────────────────────────

export function daysFromCivil(y: number, m: number, d: number): number {
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function civilFromDays(z: number): [number, number, number] {
  z += 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return [yoe + era * 400 + (m <= 2 ? 1 : 0), m, d];
}

export function daysInMonth(y: number, m: number): number {
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  return m === 2 ? (leap ? 29 : 28) : [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]!;
}

/** 1 (Monday) to 7 (Sunday); 1970-01-01 was a Thursday. */
const isoWeekday = (z: number) => ((((z + 3) % 7) + 7) % 7) + 1;

/** A zone argument's offset in minutes: "UTC", or "+HH:MM" / "-HH:MM" up to 18:00. */
export function zoneOffsetMinutes(zone: string): number | undefined {
  if (zone === 'UTC') return 0;
  const m = /^([+-])(\d\d):(\d\d)$/.exec(zone);
  if (!m) return undefined;
  const h = Number(m[2]), mi = Number(m[3]);
  if (mi > 59 || h * 60 + mi > 18 * 60) return undefined;
  return (m[1] === '-' ? -1 : 1) * (h * 60 + mi);
}

// ── Date patterns ────────────────────────────────────────────────────────────

type Token = { letter: string; count: number } | { text: string[] };

export class DatePatternError extends Error {}

const FIELD_COUNTS: Record<string, number[]> = {
  y: [2, 4], M: [1, 2], d: [1, 2], H: [1, 2], m: [1, 2], s: [1, 2],
  S: [1, 2, 3, 4, 5, 6, 7, 8, 9], X: [2, 3],
};

const patternCache = new Map<string, Token[] | 'iso'>();

/** A date pattern's tokens, or 'iso' for the empty one; a DatePatternError
 *  names what is outside the dialect. */
export function compilePattern(pattern: string): Token[] | 'iso' {
  const hit = patternCache.get(pattern);
  if (hit) return hit;
  const out: Token[] | 'iso' = pattern === '' ? 'iso' : tokenize(pattern);
  patternCache.set(pattern, out);
  return out;
}

function tokenize(pattern: string): Token[] {
  const s = Array.from(pattern);
  const bad = (why: string): never => { throw new DatePatternError(`date pattern '${pattern}': ${why} (rule 12.10)`); };
  const out: Token[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    if (c === "'") {
      if (s[i + 1] === "'") { out.push({ text: ["'"] }); i += 2; continue; }
      const text: string[] = [];
      i++;
      for (;;) {
        if (i >= s.length) bad('a quote is not closed');
        if (s[i] === "'") {
          if (s[i + 1] === "'") { text.push("'"); i += 2; continue; }
          i++;
          break;
        }
        text.push(s[i++]!);
      }
      out.push({ text });
    } else if (/^[A-Za-z]$/.test(c)) {
      let n = 1;
      while (s[i + n] === c) n++;
      if (!FIELD_COUNTS[c]?.includes(n)) bad(`${c.repeat(n)} is not in the dialect`);
      out.push({ letter: c, count: n });
      i += n;
    } else {
      out.push({ text: [c] });
      i++;
    }
  }
  return out;
}

interface Parsed { day: number; ms: number; offset?: number }

const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';

class Cursor {
  i = 0;
  constructor(readonly s: string[]) {}
  /** n to max digits, greedily; undefined when fewer than n. */
  digits(n: number, max: number): number | undefined {
    let v = 0, k = 0;
    while (k < max && isDigit(this.s[this.i])) { v = v * 10 + Number(this.s[this.i]); this.i++; k++; }
    return k < n ? undefined : v;
  }
  /** A fraction of n to max digits, as milliseconds, past them truncated. */
  fraction(n: number, max: number): number | undefined {
    const b = this.i;
    if (this.digits(n, max) === undefined) return undefined;
    let ms = 0;
    for (let k = 0; k < 3; k++) ms = ms * 10 + (b + k < this.i ? Number(this.s[b + k]) : 0);
    return ms;
  }
  at(c: string) { return this.s[this.i] === c; }
  get done() { return this.i === this.s.length; }
}

interface Fields { year: number; month: number; day: number; hour: number; minute: number; second: number; ms: number }

function finish(f: Fields, offset?: number): Parsed | undefined {
  if (f.month < 1 || f.month > 12 || f.day < 1 || f.day > daysInMonth(f.year, f.month) ||
      f.hour > 23 || f.minute > 59 || f.second > 59) return undefined;
  return { day: daysFromCivil(f.year, f.month, f.day),
           ms: ((f.hour * 60 + f.minute) * 60 + f.second) * 1000 + f.ms, offset };
}

const defaults = (): Fields => ({ year: 1970, month: 1, day: 1, hour: 0, minute: 0, second: 0, ms: 0 });

/** +HH:MM (colon) or +HHMM, or Z. */
function offsetAt(c: Cursor, colon: boolean): number | undefined {
  if (c.at('Z')) { c.i++; return 0; }
  if (!c.at('+') && !c.at('-')) return undefined;
  const sign = c.at('-') ? -1 : 1;
  c.i++;
  const h = c.digits(2, 2);
  if (h === undefined) return undefined;
  if (colon) { if (!c.at(':')) return undefined; c.i++; }
  const m = c.digits(2, 2);
  if (m === undefined || m > 59 || h * 60 + m > 18 * 60) return undefined;
  return sign * (h * 60 + m);
}

/** The ISO forms (the spec's README, Dates and Times), the code points up to
 *  U+0020 around the string left out. For a timestamp: yyyy[-M[-d]], then
 *  optionally (T| ) H[:m[:s[.f{0,9}]]], and after the seconds alone an offset,
 *  with code points up to U+0020 before it or not: Z, UTC, +H[H][[:]MM]. For a
 *  date: yyyy[-M[-d]], and after a whole yyyy-M-d a space or T and anything. */
function parseIso(all: string[], dateOnly: boolean): Parsed | undefined {
  let b = 0, e = all.length;
  while (b < e && all[b]!.codePointAt(0)! <= 0x20) b++;
  while (e > b && all[e - 1]!.codePointAt(0)! <= 0x20) e--;
  const c = new Cursor(all.slice(b, e));
  const f = defaults();
  const y = c.digits(4, 4);
  if (y === undefined || isDigit(c.s[c.i])) return undefined;
  f.year = y;
  let wholeDate = false;
  if (c.at('-')) {
    c.i++;
    const m = c.digits(1, 2);
    if (m === undefined) return undefined;
    f.month = m;
    if (c.at('-')) {
      c.i++;
      const d = c.digits(1, 2);
      if (d === undefined) return undefined;
      f.day = d;
      wholeDate = true;
    }
  }
  if (dateOnly) {
    // After a whole date, a space or T, and what follows is not read.
    if (!c.done && !(wholeDate && (c.at(' ') || c.at('T')))) return undefined;
    return finish(f);
  }
  let offset: number | undefined;
  if (c.at('T') || c.at(' ')) {
    c.i++;
    const h = c.digits(1, 2);
    if (h === undefined) return undefined;
    f.hour = h;
    if (c.at(':')) {
      c.i++;
      const mi = c.digits(1, 2);
      if (mi === undefined) return undefined;
      f.minute = mi;
      if (c.at(':')) {
        c.i++;
        const se = c.digits(1, 2);
        if (se === undefined) return undefined;
        f.second = se;
        if (c.at('.')) {
          c.i++;
          const ms = c.fraction(0, 9);
          if (ms === undefined) return undefined;
          f.ms = ms;
        }
        // An offset, after the seconds alone.
        while (!c.done && c.s[c.i]!.codePointAt(0)! <= 0x20) c.i++;
        if (!c.done) {
          if (c.at('Z')) { c.i++; offset = 0; }
          else if (c.s.length - c.i === 3 && c.s.slice(c.i).join('') === 'UTC') { c.i += 3; offset = 0; }
          else if (c.at('+') || c.at('-')) {
            const sign = c.at('-') ? -1 : 1;
            c.i++;
            const hb = c.i;
            const oh = c.digits(1, 2);
            if (oh === undefined) return undefined;
            let om: number | undefined = 0;
            if (c.at(':')) { c.i++; om = c.digits(2, 2); }
            else if (!c.done && c.i - hb === 2) om = c.digits(2, 2);
            if (om === undefined || om > 59 || oh * 60 + om > 18 * 60) return undefined;
            offset = sign * (oh * 60 + om);
          }
        }
      }
    }
  }
  return c.done ? finish(f, offset) : undefined;
}

/** dateOnly: parse_date's ISO form, not parse_timestamp's (they differ only
 *  without a pattern). */
export function parseByPattern(s: string, pattern: string, dateOnly = false): Parsed | undefined {
  const tokens = compilePattern(pattern);
  const cps = Array.from(s);
  if (tokens === 'iso') return parseIso(cps, dateOnly);
  const c = new Cursor(cps);
  const f = defaults();
  let offset: number | undefined;
  for (const t of tokens) {
    if ('text' in t) {
      for (const ch of t.text) { if (c.s[c.i] !== ch) return undefined; c.i++; }
      continue;
    }
    if (t.letter === 'S') {
      const ms = c.fraction(1, t.count);        // 1 to n digits
      if (ms === undefined) return undefined;
      f.ms = ms;
      continue;
    }
    if (t.letter === 'X') {
      offset = offsetAt(c, t.count === 3);
      if (offset === undefined) return undefined;
      continue;
    }
    const v = t.letter === 'y' ? c.digits(t.count, t.count) : c.digits(t.count === 2 ? 2 : 1, 2);
    if (v === undefined) return undefined;
    switch (t.letter) {
      case 'y': f.year = t.count === 2 ? 2000 + v : v; break;
      case 'M': f.month = v; break;
      case 'd': f.day = v; break;
      case 'H': f.hour = v; break;
      case 'm': f.minute = v; break;
      default: f.second = v; break;
    }
  }
  return c.done ? finish(f, offset) : undefined;
}

// ── The functions ─────────────────────────────────────────────────────────────

const DATE_RESULTS = new Set(['date_add', 'add_months', 'last_day', 'make_date', 'parse_date', 'to_date']);
const TIMESTAMP_RESULTS = new Set(['parse_timestamp', 'to_timestamp', 'from_unix_seconds']);

export const DATE_FUNCTIONS = new Set([
  'year', 'quarter', 'month', 'day', 'day_of_week', 'day_of_year', 'week_of_year', 'hour', 'minute',
  'second', 'date_add', 'add_months', 'date_diff', 'months_between', 'last_day', 'date_trunc',
  'make_date', 'parse_date', 'parse_timestamp', 'to_date', 'to_timestamp', 'unix_seconds',
  'from_unix_seconds',
]);

const baseName = (fn: string) => fn.slice(Math.max(fn.lastIndexOf('.'), fn.lastIndexOf('/')) + 1);

/** Whether an expression gives dates or timestamps: a reference by its
 *  value's dtype, a call by the type its function returns. */
export function temporalKind(expr: Expression, ns: NS): Kind | undefined {
  if (expr.ref) {
    const dt = ns.get(expr.ref.value ?? '')?.dtype;
    return dt === 'DATE' ? 'D' : dt === 'TIMESTAMP' ? 'T' : undefined;
  }
  if (!expr.apply) return undefined;
  const fn = baseName(expr.apply.function ?? '');
  const args = expr.apply.arguments ?? [];
  if (DATE_RESULTS.has(fn)) return 'D';
  if (TIMESTAMP_RESULTS.has(fn)) return 'T';
  if ((fn === 'date_trunc' || fn === 'coalesce') && args.length) return temporalKind(args[0]!, ns);
  if (fn === 'if' && args.length === 3) return temporalKind(args[1]!, ns) ?? temporalKind(args[2]!, ns);
  if ((fn === 'nullif' || fn === 'greatest' || fn === 'least') && args.length) return temporalKind(args[0]!, ns);
  if (fn === 'case_when' && args.length >= 3) {
    // The values: arguments 1, 3, ... and the default.
    for (let k = 1; k < args.length; k += 2) { const t = temporalKind(args[k]!, ns); if (t) return t; }
    return temporalKind(args[args.length - 1]!, ns);
  }
  return undefined;
}

function local(kind: Kind, x: number, offset: number): [number, number] {
  if (kind === 'D') return [Math.floor(x), 0];
  const l = x + offset * 60000;
  const z = Math.floor(l / MS_PER_DAY);
  return [z, l - z * MS_PER_DAY];
}

function part(fn: string, kind: Kind, x: number, offset: number): number {
  const [z, ms] = local(kind, x, offset);
  const [y, m, d] = civilFromDays(z);
  switch (fn) {
    case 'year': return y;
    case 'quarter': return Math.floor((m - 1) / 3) + 1;
    case 'month': return m;
    case 'day': return d;
    case 'day_of_week': return isoWeekday(z);
    case 'day_of_year': return z - daysFromCivil(y, 1, 1) + 1;
    case 'week_of_year': {
      const thursday = z - (isoWeekday(z) - 1) + 3;
      return Math.floor((thursday - daysFromCivil(civilFromDays(thursday)[0], 1, 1)) / 7) + 1;
    }
    case 'hour': return Math.floor(ms / 3600000);
    case 'minute': return Math.floor(ms / 60000) % 60;
    default: return Math.floor(ms / 1000) % 60;
  }
}

function addMonths(x: number, n: number): number {
  const [y, m, d] = civilFromDays(Math.floor(x));
  const total = y * 12 + (m - 1) + Math.trunc(n);
  const ny = Math.floor(total / 12), nm = total - ny * 12 + 1;
  return daysFromCivil(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

function monthsBetween(ek: Kind, end: number, sk: Kind, start: number, offset: number): number {
  const [z1, ms1] = local(ek, end, offset), [z2, ms2] = local(sk, start, offset);
  const [y1, m1, d1] = civilFromDays(z1), [y2, m2, d2] = civilFromDays(z2);
  const months = (y1 * 12 + m1) - (y2 * 12 + m2);
  if (d1 === d2 || (d1 === daysInMonth(y1, m1) && d2 === daysInMonth(y2, m2))) return months;
  return months + ((d1 - d2) * 86400 + (ms1 - ms2) / 1000) / (31 * 86400);
}

function dateTrunc(kind: Kind, x: number, unit: string, offset: number): number {
  const [z, ms] = local(kind, x, offset);
  const [y, m] = civilFromDays(z);
  let day = z;
  if (unit === 'year') day = daysFromCivil(y, 1, 1);
  else if (unit === 'quarter') day = daysFromCivil(y, Math.floor((m - 1) / 3) * 3 + 1, 1);
  else if (unit === 'month') day = daysFromCivil(y, m, 1);
  else if (unit === 'week') day = z - (isoWeekday(z) - 1);
  if (kind === 'D') return day;
  let l = day * MS_PER_DAY;
  if (unit === 'hour') l += Math.floor(ms / 3600000) * 3600000;
  else if (unit === 'minute') l += Math.floor(ms / 60000) * 60000;
  else if (unit === 'second') l += Math.floor(ms / 1000) * 1000;
  return l - offset * 60000;
}

function fromUnixSeconds(x: number): number {
  const r = x * 1000, n = Math.round(r);
  return Math.abs(r - n) <= 1e-9 * Math.max(1, Math.abs(r)) ? n : Math.floor(r);
}

const UNITS = new Set(['year', 'quarter', 'month', 'week', 'day', 'hour', 'minute', 'second']);
const PARTS = new Set(['year', 'quarter', 'month', 'day', 'day_of_week', 'day_of_year', 'week_of_year',
                       'hour', 'minute', 'second']);

/**
 * Evaluate one of DATE_FUNCTIONS. args are its argument expressions (for the
 * kinds and literals), values their values on the row.
 */
export function dateFunction(fn: string, args: Expression[], values: Value[], ns: NS): number {
  const bad = (why: string): never => { throw new Error(`expression: ${fn}: ${why}`); };
  const literal = (k: number): string | undefined => {
    if (k >= args.length) return undefined;
    const v = args[k]!.literal?.string_value;
    if (v === undefined || args[k]!.ref || args[k]!.apply) bad(`argument ${k} must be a string literal`);
    return v;
  };
  const zone = (k: number): number => {
    const z = literal(k);
    if (z === undefined) return 0;
    const off = zoneOffsetMinutes(z);
    if (off === undefined) bad(`zone '${z}' is not UTC or +HH:MM / -HH:MM (rule 12.10)`);
    return off!;
  };
  const kind = (k: number): Kind => temporalKind(args[k]!, ns) ?? bad(`argument ${k} must be a DATE or TIMESTAMP value`);
  const num = (k: number) => Number(values[k]);

  if (PARTS.has(fn)) {
    const k = kind(0);
    if (k === 'D' && (fn === 'hour' || fn === 'minute' || fn === 'second')) bad('x must be a TIMESTAMP');
    const off = zone(1);
    return isNull(values[0]!) ? NULL : part(fn, k, num(0), off);
  }
  if (fn === 'parse_date' || fn === 'parse_timestamp') {
    const pattern = literal(1) ?? '';
    compilePattern(pattern);                              // a bad pattern is an error
    const off = fn === 'parse_timestamp' ? zone(2) : 0;
    const x = values[0];
    if (typeof x !== 'string') return NULL;              // a null string
    const p = parseByPattern(x, pattern, fn === 'parse_date');
    if (!p) return NULL;
    return fn === 'parse_date' ? p.day : p.day * MS_PER_DAY + p.ms - (p.offset ?? off) * 60000;
  }
  if (fn === 'months_between') {
    const ek = kind(0), sk = kind(1), off = zone(2);
    return isNull(values[0]!) || isNull(values[1]!) ? NULL : monthsBetween(ek, num(0), sk, num(1), off);
  }
  if (fn === 'date_trunc') {
    const k = kind(0), unit = literal(1) ?? '';
    if (!UNITS.has(unit)) bad(`unit '${unit}' (rule 12.10)`);
    const off = zone(2);
    return isNull(values[0]!) ? NULL : dateTrunc(k, num(0), unit, off);
  }
  if (fn === 'to_date' || fn === 'to_timestamp') {
    const off = zone(1);
    if (isNull(values[0]!)) return NULL;
    return fn === 'to_date' ? Math.floor((num(0) + off * 60000) / MS_PER_DAY) : Math.floor(num(0)) * MS_PER_DAY - off * 60000;
  }
  if (values.slice(0, fn === 'make_date' ? 3 : fn === 'last_day' || fn === 'unix_seconds' || fn === 'from_unix_seconds' ? 1 : 2)
    .some(isNull)) return NULL;
  switch (fn) {
    case 'last_day': { const [y, m] = civilFromDays(Math.floor(num(0))); return daysFromCivil(y, m, daysInMonth(y, m)); }
    case 'unix_seconds': return num(0) / 1000;
    case 'from_unix_seconds': return fromUnixSeconds(num(0));
    case 'date_add': return num(0) + Math.trunc(num(1));
    case 'date_diff': return num(0) - num(1);
    case 'add_months': return addMonths(num(0), num(1));
    case 'make_date': {
      const y = Math.trunc(num(0)), m = Math.trunc(num(1)), d = Math.trunc(num(2));
      if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return NULL;
      return daysFromCivil(y, m, d);
    }
    default: return bad('is not implemented');
  }
}

/** A DATE or TIMESTAMP input's values as the format's numbers: a JavaScript
 *  Date (its instant), a number (taken as days or milliseconds already), or
 *  null. */
export function temporalInput(td: TensorData, raw: unknown, kind: Kind): TensorData {
  const vals = Array.isArray(raw) ? raw : [raw];
  if (!vals.some(v => v instanceof Date)) return { ...td, dtype: kind === 'D' ? 'DATE' : 'TIMESTAMP' };
  const data = new Float64Array(vals.length);
  vals.forEach((v, i) => {
    const ms = v instanceof Date ? v.getTime() : v === null || v === undefined ? NaN : Number(v);
    data[i] = v instanceof Date && kind === 'D' ? Math.floor(ms / MS_PER_DAY) : ms;
  });
  return { dtype: kind === 'D' ? 'DATE' : 'TIMESTAMP', shape: [vals.length], data };
}
