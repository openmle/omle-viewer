// format_date and number_to_string (omle.functions 0.3). omle-runtime's
// src/datetime_fns.cpp (DatePattern::format) and src/number_format.h write the
// same.

import type { Expression } from '../ir.js';
import type { TensorData } from './ops.js';
import { civilFromDays, compilePattern, temporalKind, zoneOffsetMinutes } from './datetime.js';

type NS = Map<string, TensorData>;
const MS_PER_DAY = 86400000;

const pad = (v: number, w: number) => (v < 0 ? '-' : '') + String(Math.abs(v)).padStart(w, '0');

/** x (a date or timestamp) written by a date pattern, in a zone. */
export function formatDate(args: Expression[], x: number, ns: NS): string | null {
  const bad = (why: string): never => { throw new Error(`expression: format_date: ${why}`); };
  const kind = temporalKind(args[0]!, ns) ?? bad('x must be a DATE or TIMESTAMP value');
  const pattern = args[1]?.literal?.string_value;
  if (!pattern) bad('the pattern must be a non-empty literal');
  const tokens = compilePattern(pattern!);
  if (tokens === 'iso') bad('the pattern must be a non-empty literal');
  let offset = 0;
  if (args.length > 2) {
    const z = args[2]!.literal?.string_value;
    const off = z === undefined ? undefined : zoneOffsetMinutes(z);
    if (off === undefined) bad('zone is not UTC or +HH:MM / -HH:MM (rule 12.10)');
    offset = off!;
  }
  if (Number.isNaN(x)) return null;
  let z: number, msOfDay: number;
  if (kind === 'D') { z = Math.floor(x); msOfDay = 0; }
  else { const l = x + offset * 60000; z = Math.floor(l / MS_PER_DAY); msOfDay = l - z * MS_PER_DAY; }
  const [y, m, d] = civilFromDays(z);
  const ms = Math.floor(msOfDay);
  const hh = Math.floor(ms / 3600000), mi = Math.floor(ms / 60000) % 60, ss = Math.floor(ms / 1000) % 60, frac = ms % 1000;
  let out = '';
  for (const t of tokens as Exclude<typeof tokens, 'iso'>) {
    if ('text' in t) { out += t.text.join(''); continue; }
    const two = t.count === 2;
    switch (t.letter) {
      case 'y': out += t.count === 2 ? pad(((y % 100) + 100) % 100, 2) : pad(y, 4); break;
      case 'M': out += pad(m, two ? 2 : 1); break;
      case 'd': out += pad(d, two ? 2 : 1); break;
      case 'H': out += pad(hh, two ? 2 : 1); break;
      case 'm': out += pad(mi, two ? 2 : 1); break;
      case 's': out += pad(ss, two ? 2 : 1); break;
      case 'S': out += (String(frac).padStart(3, '0') + '0'.repeat(9)).slice(0, t.count); break;
      default: {
        if (offset === 0) { out += 'Z'; break; }
        const a = Math.abs(offset);
        out += (offset < 0 ? '-' : '+') + pad(Math.floor(a / 60), 2) + (t.count === 3 ? ':' : '') + pad(a % 60, 2);
      }
    }
  }
  return out;
}

interface Digits { digits: string; point: number }   // |x| = 0.digits x 10^point

/** Digits and point from toExponential's text. */
function fromExponential(e: string): Digits {
  const [mant, exp] = e.split('e');
  const digits = mant!.replace('.', '').replace(/0+$/, '') || '0';
  return { digits, point: Number(exp) + 1 };
}

/** A finite, positive double as an exact fraction num / den. */
function exactValue(x: number): [bigint, bigint] {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0);
  const e = Number((bits >> 52n) & 0x7ffn);
  let m = bits & ((1n << 52n) - 1n);
  let exp: number;
  if (e === 0) exp = -1074; else { m |= 1n << 52n; exp = e - 1075; }
  return exp >= 0 ? [m << BigInt(exp), 1n] : [m, 1n << BigInt(-exp)];
}

/** v x 10^k as an exact fraction. */
const decimalValue = (v: bigint, k: number): [bigint, bigint] =>
  (k >= 0 ? [v * 10n ** BigInt(k), 1n] : [v, 10n ** BigInt(-k)]);

/** |p - q| compared with |r - q| for exact fractions: <0, 0, >0. */
function compareDistance(p: [bigint, bigint], r: [bigint, bigint], q: [bigint, bigint]): number {
  const abs = (z: bigint) => (z < 0n ? -z : z);
  const dp = abs(p[0] * q[1] - q[0] * p[1]) * r[1];   // |p - q| * p1 q1 r1
  const dr = abs(r[0] * q[1] - q[0] * r[1]) * p[1];   // |r - q| * r1 q1 p1
  return dp < dr ? -1 : dp > dr ? 1 : 0;
}

/**
 * The fewest digits that read back as the float32 f, the closest among them,
 * a tie to the even digit (Java's choice; toExponential rounds a tie up).
 * Decided on the float's exact value.
 */
function shortestFloatDigits(f: number): Digits {
  const a = Math.abs(f);
  const exact = exactValue(a);
  for (let p = 1; p <= 9; p++) {
    const rounded = fromExponential(a.toExponential(p - 1));
    const k = rounded.point - p;                      // v x 10^k, v of p digits
    const base = BigInt(rounded.digits.padEnd(p, '0'));
    let best: { v: bigint; d: [bigint, bigint] } | null = null;
    for (const v of [base - 1n, base, base + 1n]) {
      if (v <= 0n) continue;
      if (Math.fround(Number(`${v}e${k}`)) !== a) continue;
      const d = decimalValue(v, k);
      if (!best) { best = { v, d }; continue; }
      const c = compareDistance(d, best.d, exact);
      if (c < 0 || (c === 0 && v % 2n === 0n)) best = { v, d };
    }
    if (best) return fromExponential(Number(`${best.v}e${k}`).toExponential(p - 1));
  }
  return fromExponential(a.toExponential(8));
}

/** x as Java's Double.toString (JDK 19 and later) or Float.toString writes it;
 *  null for NaN. */
export function javaNumberString(x: number, asFloat: boolean): string | null {
  if (Number.isNaN(x)) return null;
  const neg = x < 0 || Object.is(x, -0);
  const v = asFloat ? Math.fround(x) : x;
  if (!Number.isFinite(v)) return neg ? '-Infinity' : 'Infinity';
  if (v === 0) return neg ? '-0.0' : '0.0';
  let d = asFloat ? shortestFloatDigits(v) : fromExponential(Math.abs(v).toExponential());
  // One digit: a two-digit decimal that reads back is at least as close; Java
  // takes it (Double.MIN_VALUE is 4.9E-324).
  if (d.digits.length === 1) {
    const two = Number(Math.abs(v).toExponential(1));
    if (asFloat ? Math.fround(two) === Math.abs(v) : two === Math.abs(v))
      d = fromExponential(Math.abs(v).toExponential(1));
  }
  const exp = d.point - 1, n = d.digits.length;
  let out = neg ? '-' : '';
  if (exp >= -3 && exp < 7) {
    if (d.point <= 0) out += '0.' + '0'.repeat(-d.point) + d.digits;
    else if (d.point >= n) out += d.digits + '0'.repeat(d.point - n) + '.0';
    else out += d.digits.slice(0, d.point) + '.' + d.digits.slice(d.point);
  } else {
    out += d.digits[0] + '.' + (n > 1 ? d.digits.slice(1) : '0') + 'E' + exp;
  }
  return out;
}
