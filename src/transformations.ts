import { Engine, expandFeatures, formatExpression, tensorToData } from '@openmle/omle';
import type { CompositeNode, Expression, NameRef, Node, OMLEModel, SerializedTensor, StepSnapshot } from '@openmle/omle';
import { resolveInputGroups } from './components/featureContext.ts';
import { tvTensor } from './components/shared/tensorValue.ts';

export type Cell = number | string | boolean | null | undefined;

export function attributeValues(model: OMLEModel, node: Node, name: string): Cell[] {
  const attr = node.attributes?.find(a => a.name === name);
  if (!attr) return [];
  const tensor = tvTensor(attr, model);
  if (tensor) return Array.from<Cell>(tensorToData(tensor).data);
  return attr.ints ?? attr.strings ?? attr.float64s ?? attr.float32s ?? attr.bools?.map(Number) ?? [];
}

export function width(t: SerializedTensor) {
  return t.shape.slice(1).reduce((a, b) => a * b, 1);
}

// A step may contain only a prefix of a batch. Never shift subsequent columns
// into a missing slot or interpret an uncaptured indicator as zero.
export function cell(t: SerializedTensor | undefined, row: number, column = 0): Cell {
  if (!t || column < 0 || column >= width(t) || row >= t.shape[0]) return;
  return t.data?.[row * width(t) + column];
}

export function traceSize(step?: StepSnapshot) {
  let rows = 0, captured = 0, partial = false;
  for (const t of [...Object.values(step?.inputs ?? {}), ...Object.values(step?.outputs ?? {})]) {
    const cols = width(t), length = t.data?.length ?? 0;
    if (cols <= 0) continue;
    rows = Math.max(rows, t.shape[0] ?? 0);
    captured = Math.max(captured, Math.ceil(length / cols));
    if (!t.data || length < cols * t.shape[0]) partial = true;
  }
  return { rows, captured: Math.min(rows, captured), partial };
}

export interface SourceSlot {
  index: number;
  source: string;
  column: number;
  name: string;
  value: Cell;
}

/**
 * The column a field reference names in its value (format 0.7): its index
 * among the value's column names, or -1 when it names none or sets no field.
 */
export function fieldColumn(model: OMLEModel, ref: NameRef, scope: string[] = []): number {
  if (!ref.field) return -1;
  const scopes: CompositeNode[] = [{ nodes: model.nodes }];
  for (const name of scope) {
    const parent = scopes[scopes.length - 1].nodes?.find(n => n.name === name)?.composite;
    if (!parent) return -1;
    scopes.push(parent);
  }
  // An inherited value keeps its columns under the composite's local alias.
  let value = ref.value;
  for (const { nodes, input_aliases } of scopes.reverse()) {
    for (const node of nodes ?? []) {
      const output = node.outputs?.find(o => o.name === value);
      if (output) return output.field_names?.indexOf(ref.field) ?? -1;
    }
    value = input_aliases?.find(a => a.to_name === value)?.from_name ?? value;
  }
  const input = model.inputs?.find(i => i.name === value);
  const feature = expandFeatures(input?.features ?? []).find(f => f.name === ref.field);
  return feature ? feature.index ?? 0 : -1;
}

/** A reference as the viewer shows it: the value, or value.field for one column. */
export function refLabel(ref: NameRef): string {
  return ref.field ? `${ref.value}.${ref.field}` : ref.value;
}

/**
 * A reference's cell in a step: the value's (at column, for a whole value), or
 * the field's column of it. A step records a field reference's input as the
 * whole value it names a column of.
 */
export function refCell(model: OMLEModel, step: StepSnapshot | undefined, ref: NameRef, row: number,
                        column = 0): Cell {
  const tensor = step?.inputs[ref.value];
  if (!ref.field) return cell(tensor, row, column);
  if (tensor && width(tensor) <= 1) return cell(tensor, row, 0);
  const k = fieldColumn(model, ref);
  return k < 0 ? undefined : cell(tensor, row, k);
}

export function inputLayout(model: OMLEModel, node: Node, step?: StepSnapshot, row = 0) {
  const slots: SourceSlot[] = [];
  const inputGroups: { name: string; start: number; count: number }[] = [];
  for (const { ref, names } of resolveInputGroups(model, node).groups) {
    const tensor = step?.inputs[ref.value];
    const size = tensor && !ref.field && width(tensor) > 0 ? width(tensor) : names.length;
    // Keep each reference separate, even when a value appears more than once.
    inputGroups.push({ name: refLabel(ref), start: slots.length, count: size });
    const field = ref.field && (!tensor || width(tensor) > 1) ? fieldColumn(model, ref) : 0;
    for (let i = 0; i < size; i++) {
      const column = field + i;
      slots.push({ index: slots.length, source: ref.value, column,
        name: names[i] ?? ref.value + '[' + i + ']', value: cell(tensor, row, column) });
    }
  }
  return { slots, inputGroups };
}

export function inputSlots(model: OMLEModel, node: Node, step?: StepSnapshot, row = 0): SourceSlot[] {
  return inputLayout(model, node, step, row).slots;
}

export function mapSlots(node: Node, slots: SourceSlot[]) {
  const names = node.attributes?.find(a => a.name === 'names')?.strings;
  const indices = node.attributes?.find(a => a.name === 'indices')?.ints ?? [];
  const named = new Map<string, SourceSlot>();
  if (names?.length) {
    for (const slot of slots) {
      if (!named.has(slot.source)) named.set(slot.source, slot);
      named.set(slot.name, slot);
    }
  }
  const selected = node.op === 'Concat' ? slots : names?.length
    ? names.map(name => name == null ? undefined : named.get(name))
    : indices.map(i => slots[i]);
  const used = new Set(selected);
  const labels = node.outputs?.[0]?.field_names;
  return {
    outputs: selected.map((source, index) => ({
      index, source, name: labels?.[index] ?? source?.name ?? names?.[index] ?? 'Slot ' + indices[index],
    })),
    dropped: slots.filter(slot => !used.has(slot)),
  };
}

export function scalerRows(model: OMLEModel, node: Node, slots: SourceSlot[]) {
  const minMax = node.op === 'MinMaxScaler';
  const centers = node.op === 'MaxAbsScaler' ? [] : attributeValues(model, node,
    minMax ? 'data_min' : node.op === 'RobustScaler' ? 'center' : 'mean');
  // Both converters store max − min in data_max, the divisor used by omle.js.
  const scales = attributeValues(model, node, minMax ? 'data_max' : 'scale');
  const range = minMax ? {
    min: node.attributes?.find(a => a.name === 'feature_range_min')?.f64
      ?? node.attributes?.find(a => a.name === 'feature_range_min')?.f32 ?? 0,
    max: node.attributes?.find(a => a.name === 'feature_range_max')?.f64
      ?? node.attributes?.find(a => a.name === 'feature_range_max')?.f32 ?? 1,
  } : undefined;
  const labels = node.outputs?.[0]?.field_names;
  const rows = Array.from({ length: Math.max(slots.length, centers.length, scales.length) }, (_, i) => ({
    index: i, name: labels?.[i] ?? slots[i]?.name ?? 'Feature ' + i, input: slots[i]?.value,
    center: centers[i] ?? 0, scale: scales[i] ?? 1,
  }));
  return { rows, centered: !!centers.length, scaled: !!scales.length, range };
}

// A category tensor may store numeric keys as strings. Preserve exact
// matches (including null) before trying the alternate representation.
export function categoryIndex(entries: { category: Cell }[], input: Cell) {
  if (input === undefined) return -1;
  const exact = entries.findIndex(e => e.category === input);
  if (exact >= 0) return exact;
  if (typeof input === 'number') {
    return entries.findIndex(({ category }) => Number.isNaN(input)
      ? String(category).toLowerCase() === 'nan'
      : typeof category === 'string' && category.trim() !== '' && Number(category) === input);
  }
  if (typeof input === 'string' && input.trim()) {
    return entries.findIndex(e => typeof e.category === 'number' && e.category === Number(input));
  }
  return -1;
}

export function encoderGroups(model: OMLEModel, node: Node, slots: SourceSlot[]) {
  const labels = node.op === 'LabelEncoder';
  const categories = attributeValues(model, node, labels ? 'labels' : 'categories');
  const offsets = attributeValues(model, node, labels ? 'label_offsets' : 'category_offsets').map(Number);
  if (!offsets.length) offsets.push(0, categories.length);
  if (!categories.length || offsets[0] !== 0 || offsets[offsets.length - 1] !== categories.length ||
      offsets.some((n, i) => !Number.isSafeInteger(n) || n < offsets[i - 1])) return [];
  const oneHot = node.op === 'OneHotEncoder';
  const drop = oneHot && node.attributes?.some(a => a.name === 'drop_last' && a.b);
  const values = attributeValues(model, node, 'encoded_values');
  const defaults = attributeValues(model, node, 'default_values');
  const multi = node.attributes?.some(a => a.name === 'target_kind' && a.s === 'multiclass');
  const size = multi ? values.length / categories.length : 1;
  if (!Number.isInteger(size) || size < 1) return [];
  let offset = 0;
  return offsets.slice(1).map((end, i) => {
    const start = offsets[i];
    const base = offset;
    const count = oneHot ? Math.max(0, end - start - (drop ? 1 : 0)) : size;
    offset += count;
    const entries = categories.slice(start, end).map((category, j) => {
      const position = oneHot && j >= count ? undefined : base + (oneHot ? j : 0);
      const label = position === undefined ? undefined : node.outputs?.[0]?.field_names?.[position];
      const encoded = values.length ? values.slice((start + j) * size, (start + j + 1) * size) : [j];
      return { category, position, label, encoded };
    });
    return { index: i, name: slots[i]?.name ?? 'Feature ' + i, input: slots[i]?.value, base, count, entries,
      fallback: defaults.slice(i * size, (i + 1) * size) };
  });
}

// Use the same OMLE expression language as inference. Only the root output is
// captured directly, so intermediate results must be identified as calculated.
export function expressionValue(expr: Expression, step: StepSnapshot, row: number, column: number,
                                model?: OMLEModel): Cell {
  // A field reference reads one column of the value: it becomes a reference
  // to that column's cell, under value.field.
  const fields = new Map<string, Cell>();
  const plain = (e: Expression): Expression => {
    if (e.ref?.field) {
      const label = refLabel(e.ref);
      if (!fields.has(label)) fields.set(label, model ? refCell(model, step, e.ref, row) : undefined);
      return { ref: { value: label } };
    }
    return e.apply ? { ...e, apply: { ...e.apply, arguments: (e.apply.arguments ?? []).map(plain) } } : e;
  };
  expr = plain(expr);
  const inputs: Array<[string, SerializedTensor]> = [
    ...Object.entries(step.inputs),
    ...[...fields].map(([name, value]): [string, SerializedTensor] =>
      [name, { dtype: typeof value === 'string' ? 'STRING' : 'FLOAT64', shape: [1], data: [value] } as SerializedTensor]),
  ];
  const data = Object.fromEntries(inputs.map(([name, t], i) => {
    const value = fields.has(name) ? fields.get(name) : cell(t, row, i === 0 ? column : 0);
    return [name, { dtype: t.dtype, shape: [1], data: [value] }];
  }));
  if (inputs.some(([name]) => data[name].data[0] === undefined)) return;
  try {
    const engine = new Engine({
      inputs: inputs.map(([name]) => ({ name })),
      nodes: [{ name: 'expression', domain: 'omle.core', op: 'Derive',
        inputs: inputs.map(([value]) => ({ name: { value } })),
        attributes: [{ name: 'expr', expr: formatExpression(expr) }], outputs: [{ name: 'result' }] }],
      outputs: [{ name: 'result' }],
    });
    return engine.run(data).result?.data[0];
  } catch {
    return undefined;
  }
}
