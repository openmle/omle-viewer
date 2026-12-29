import { display } from '../calculation.ts';
import { parameters, unavailable, type Context, type Report } from './report.ts';

// Hash keys must match the runtime byte for byte. Adapted from omle.js
// engine/preprocess.ts and engine/operators.ts (Apache-2.0). These helpers
// are internal to the package, so we can trace a bucket without allocating
// a dense output vector per input.
const utf8 = new TextEncoder();

function murmur3Hash(s: string, seed = 42): number {
  // TextEncoder: correct UTF-8 for every code point, surrogate pairs included.
  const bytes = utf8.encode(s);
  const c1 = 0xcc9e2d51, c2 = 0x1b873593;
  let h1 = seed | 0;
  const nblocks = Math.floor(bytes.length / 4);
  for (let i = 0; i < nblocks; i++) {
    let k1 = (bytes[i * 4]) | (bytes[i * 4 + 1] << 8) | (bytes[i * 4 + 2] << 16) | (bytes[i * 4 + 3] << 24);
    k1 = Math.imul(k1, c1) | 0;
    k1 = ((k1 << 15) | (k1 >>> 17)) | 0;
    k1 = Math.imul(k1, c2) | 0;
    h1 ^= k1;
    h1 = ((h1 << 13) | (h1 >>> 19)) | 0;
    h1 = (Math.imul(h1, 5) + 0xe6546b64) | 0;
  }
  let k1 = 0;
  const tail = bytes.length & 3, off = nblocks * 4;
  if (tail >= 3) k1 ^= bytes[off + 2] << 16;
  if (tail >= 2) k1 ^= bytes[off + 1] << 8;
  if (tail >= 1) {
    k1 ^= bytes[off];
    k1 = Math.imul(k1, c1) | 0;
    k1 = ((k1 << 15) | (k1 >>> 17)) | 0;
    k1 = Math.imul(k1, c2) | 0;
    h1 ^= k1;
  }
  h1 ^= bytes.length;
  h1 ^= (h1 >>> 16); h1 = Math.imul(h1, 0x85ebca6b) | 0;
  h1 ^= (h1 >>> 13); h1 = Math.imul(h1, 0xc2b2ae35) | 0;
  h1 ^= (h1 >>> 16);
  return h1;
}

function javaDoubleString(x: number): string {
  if (Number.isNaN(x)) return 'NaN';
  if (!Number.isFinite(x)) return x > 0 ? 'Infinity' : '-Infinity';
  if (x === 0) return Object.is(x, -0) ? '-0.0' : '0.0';
  const ax = Math.abs(x);
  if (ax >= 1e-3 && ax < 1e7) {
    const s = String(x);
    return s.includes('.') ? s : s + '.0';
  }
  const [mant, exp] = x.toExponential().split('e');
  return (mant!.includes('.') ? mant! : mant + '.0') + 'E' + Number(exp);
}

export function hashing(ctx: Context): Report {
  const { slots, node, step } = ctx;
  const { list, numbers, number, text, flag, output } = parameters(ctx);
  const tokens = node.op === 'HashingVectorizer';
  const size = number('num_features', 262144);
  const seed = tokens ? number('seed', 42) : 42;
  const absolute = tokens && text('index_rule', '') === 'abs_mod';
  const binary = tokens && flag('binary');
  const signed = tokens && !binary && flag('alternate_sign');
  const names = list('column_names'), categorical = numbers('categorical');
  if (!Number.isSafeInteger(size) || size < 1 || text('hash_function', 'murmurhash3') !== 'murmurhash3') {
    return unavailable('Unsupported hash function or bucket count.');
  }
  const buckets = new Map<number, { key: string; amount: number }[]>();
  let complete = true;
  for (const [i, slot] of (tokens ? slots : slots.filter(s => s.column === 0)).entries()) {
    const { value, source } = slot;
    if (value === undefined) complete = false;
    if (value == null || Number.isNaN(value) || (tokens && value === '')) continue;
    let key = String(value), amount = 1;
    if (!tokens) {
      const dtype = step?.inputs[source]?.dtype ?? '';
      if (names[i] == null) return unavailable('Column names unavailable.');
      key = String(names[i]);
      if (typeof value === 'string') key += '=' + value;
      else if (dtype === 'BOOL' || typeof value === 'boolean') key += '=' + Boolean(value);
      else if (categorical[i]) key += '=' + (/^U?INT/.test(dtype) ? Math.trunc(value) : javaDoubleString(value));
      else amount = value;
    }
    const hash = murmur3Hash(key, seed);
    const bucket = absolute ? (hash === -2147483648 ? 2147483648 - size : Math.abs(hash)) % size : ((hash % size) + size) % size;
    const entries = buckets.get(bucket) ?? [];
    entries.push({ key, amount: signed && hash < 0 ? -1 : amount });
    buckets.set(bucket, entries);
  }
  const collision = (items: { key: string }[]) => new Set(items.map(e => e.key)).size > 1;
  const groups = [...buckets].sort(([a], [b]) => a - b);
  const settings = 'MurmurHash3 · Seed ' + seed + ' · ' + (absolute ? 'Absolute modulo' : 'Nonnegative modulo');
  return {
    rule: size.toLocaleString() + ' buckets · ' + (binary ? 'Binary presence' : signed ? 'Signed counts' : 'Sum contributions'),
    settings,
    panel: () => !step ? {
      headings: tokens ? ['Input', 'Bucket rule'] : ['Column', 'Key'],
      items: tokens ? [{ cells: ['Each nonempty token', settings] }] : names.map((n, i) =>
        ({ cells: [n, categorical[i] ? 'Column = category' : 'Column for numbers · column = value for text and booleans'] })),
    } : {
      detail: (complete ? '' : 'Partial input · ') + groups.length + ' occupied buckets · ' + groups.filter(([, e]) => collision(e)).length + ' with distinct keys',
      headings: ['Bucket', 'Keys', 'Contributions', 'Calculated', 'Recorded', 'Collision'],
      items: groups.map(([bucket, entries]) => {
        const hit = collision(entries);
        const sum = binary ? 1 : entries.reduce((s, e) => s + e.amount, 0);
        return {
          cells: [bucket, entries.map(e => e.key).join(' · '), entries.map(e => display(e.amount)).join(' + '),
            complete ? sum : undefined, output(bucket), hit ? 'Yes' : 'No'], active: hit
        };
      }), empty: 'No captured keys.',
    },
    explain: i => {
      const entries = buckets.get(i) ?? [];
      return {
        feature: 'Bucket ' + i, formula: !complete ? 'Partial input' : !entries.length ? 'No matching keys' :
          binary ? 'At least one key present' : entries.map(e => display(e.amount)).join(' + '),
        terms: entries.map(e => e.key + ' → ' + display(e.amount))
      };
    },
  };
}
