// Row errors (the omle spec's README, Row Errors): a row whose input the
// model refuses. An omle.feature encoder raises one where its on_unknown or
// on_missing is "error", and error_if where its condition holds. A row error
// is not a value: whatever reads the row is in error for it too (for an
// expression, where the function looks at the argument -- if at the branch it
// takes, coalesce up to its first non-null argument). Engine.run throws the
// first at a requested output; Engine.runRows reports each, the output null
// for the row. omle-runtime computes the same.

import type { Node } from '../ir.js';
import type { TensorData } from './ops.js';
import { tensorToData } from './ops.js';
import type { ResolvedModel } from '../resolve.js';

export interface RowErrorInfo {
  /** The node that raised it; '' until the executor stamps it. */
  node: string;
  reason: string;
}
export type RowErrors = Map<number, RowErrorInfo>;

/** Thrown inside an expression's evaluation for a row in error. */
export class RowErrorSignal {
  constructor(readonly info: RowErrorInfo) {}
}

/** A row error at a model output. */
export interface RowErrorReport {
  row: number;
  output: string;
  node: string;
  reason: string;
}

/** What Engine.run throws: the first row in error. */
export class RowError extends Error {
  constructor(readonly report: RowErrorReport) {
    super(`omle: row ${report.row}: node '${report.node}': ${report.reason} (output '${report.output}')`);
    this.name = 'RowError';
  }
}

type Cell = string | number | null;

const isMissing = (v: unknown) => v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v));

/** A tensor-like attribute's values: inline, a tensor, or a tensor entry. */
function attrValues(node: Node, name: string, resolved: ResolvedModel): Cell[] | null {
  const a = (node.attributes ?? []).find(x => x.name === name);
  if (!a) return null;
  let td: TensorData | null = null;
  if (a.tensor) td = tensorToData(a.tensor);
  else if (a.tensor_ref) {
    const entry = resolved.tensorIndex.get(a.tensor_ref.id);
    if (entry?.dense) td = tensorToData(entry.dense);
  }
  if (td) return Array.from(td.data as ArrayLike<unknown>, v => (v === null || v === undefined ? null : (v as Cell)));
  const inline = (a.strings ?? a.float64s ?? a.float32s ?? a.ints) as unknown[] | undefined;
  return inline ? inline.map(v => (v === null || v === undefined ? null : (v as Cell))) : null;
}

// The attributes each encoder's table is in.
const TABLES: Record<string, [string, string | null]> = {
  OrdinalEncoder: ['categories', 'category_offsets'], OneHotEncoder: ['categories', 'category_offsets'],
  TargetEncoder: ['categories', 'category_offsets'], LabelEncoder: ['labels', 'label_offsets'],
  MapValues: ['keys', null],
};

/**
 * An encoder's row errors under on_unknown / on_missing "error": a cell that
 * matches no category of its column, or is missing where the categories do
 * not include the missing value. The lookup is the encoders': strings exactly,
 * numbers exactly with the categories as numbers. Empty without a policy.
 */
export function encoderRowErrors(node: Node, inputNames: string[], ns: Map<string, TensorData>,
                                 resolved: ResolvedModel): RowErrors {
  const errors: RowErrors = new Map();
  const policy = (name: string) => (node.attributes ?? []).find(a => a.name === name)?.s === 'error';
  const onUnknown = policy('on_unknown'), onMissing = policy('on_missing');
  const table = TABLES[node.op ?? ''];
  if (node.domain !== 'omle.feature' || !table || (!onUnknown && !onMissing)) return errors;
  const cats = attrValues(node, table[0], resolved);
  if (!cats) return errors;
  const offs = table[1] ? attrValues(node, table[1], resolved)?.map(Number) : null;
  // The data inputs' logical columns (with one input, a second may hold the table).
  const data = inputNames.length > 1 ? inputNames : inputNames.slice(0, 1);
  const cols: { td: TensorData; c: number; w: number }[] = [];
  for (const name of data) {
    const td = ns.get(name);
    if (!td) continue;
    const w = td.shape.length >= 2 ? td.shape.slice(1).reduce((a, b) => a * b, 1) : 1;
    for (let c = 0; c < w; c++) cols.push({ td, c, w });
  }
  cols.forEach(({ td, c, w }, f) => {
    const lo = offs && offs.length > f ? offs[f]! : 0;
    const hi = offs && offs.length > f + 1 ? offs[f + 1]! : cats.length;
    const block = cats.slice(lo, hi);
    const strIn = td.dtype === 'STRING';
    const hasMissing = block.some(isMissing);
    const known = new Set(block.filter(v => !isMissing(v)).map(v => (strIn ? String(v) : Number(v))));
    const where = cols.length > 1 ? ` of input column ${f}` : '';
    const N = td.shape[0] ?? 0;
    for (let r = 0; r < N; r++) {
      const v = (td.data as ArrayLike<unknown>)[r * w + c];
      if (isMissing(v)) {
        if (onMissing && !hasMissing) errors.set(r, { node: '', reason: `a missing value${where}` });
      } else if (onUnknown && !known.has(strIn ? String(v) : Number(v))) {
        const shown = strIn ? `'${String(v)}'` : String(v);
        errors.set(r, { node: '', reason: `the value ${shown} is not a known category${where}` });
      }
    }
  });
  return errors;
}

/** Row r of a tensor null: NaN, or a null string. */
export function nullRow(td: TensorData, r: number): TensorData {
  const w = td.shape.length >= 2 ? td.shape.slice(1).reduce((a, b) => a * b, 1) : 1;
  const data = td.data instanceof Float64Array ? Float64Array.from(td.data) : Array.from(td.data as ArrayLike<unknown>);
  for (let c = 0; c < w; c++)
    (data as unknown[])[r * w + c] = td.data instanceof Float64Array ? NaN : null;
  return { ...td, data: data as TensorData['data'] };
}
