import { exprTree, scalarValue, tensorToData, validateInputs } from '@openmle/omle';
import type { Feature, InputSpec, Node, OMLEModel, Tensor } from '@openmle/omle';
import { expandFeatures } from './modelFeatures.ts';

export function sampleInputs(model: OMLEModel, index: number) {
  const entries = new Map(model.tensor_entries?.map(entry => [entry.id, entry.dense]));
  const inputs: Record<string, Tensor> = Object.create(null);
  model.sample_inputs?.cases?.[index]?.inputs?.forEach((ref, i) => {
    const name = model.inputs?.[i]?.name;
    const tensor = entries.get(ref.id);
    if (name && tensor) inputs[name] = tensor;
  });
  return inputs;
}

export function sampleJson(model: OMLEModel, index: number) {
  return JSON.stringify(sampleInputs(model, index), (_, v) => Number.isNaN(v) ? 'NaN' : v, 2);
}

type Choice = { value: string; label: string };
export interface Field {
  input: InputSpec;
  column: number;
  label: string;
  feature?: Feature;
  kind: 'number' | 'integer' | 'text' | 'basket';
  choices: Choice[];
  imputed: boolean;
}

// Encoders store the vocabulary for each column in a shared tensor.
function inputMetadata(nodes: Node[], entries: OMLEModel['tensor_entries']) {
  const lists = new Map<string, string[][]>();
  const imputed = new Set<string>();
  for (const node of nodes) {
    if (node.composite?.nodes) {
      const inner = inputMetadata(node.composite.nodes, entries);
      const aliases = new Map(node.composite.input_aliases?.map(a => [a.to_name, a.from_name]));
      inner.lists.forEach((groups, name) => lists.set(aliases.get(name) ?? name, groups));
      inner.imputed.forEach(name => imputed.add(aliases.get(name) ?? name));
    }
    if (node.op === 'Imputer') {
      for (const { name } of node.inputs ?? []) if (name) imputed.add(name.field || name.value);
    }
    if (node.op === 'Derive') {
      const attr = node.attributes?.find(a => a.name === 'expr');
      const apply = attr && exprTree(attr)?.apply;
      const args = apply?.arguments ?? [];
      const name = args[0]?.ref?.field || args[0]?.ref?.value;
      // Statsmodels contrasts use exhaustive key/value pairs without a default.
      if (name && apply?.function === 'omle.functions.map_values' && args.length % 2 === 1) {
        const keys = args.filter((_, i) => i % 2 === 1).map(a => scalarValue(a.literal));
        if (keys.length && !keys.includes(undefined)) lists.set(name, [keys.map(String)]);
      }
    }
    if (node.op !== 'OneHotEncoder' && node.op !== 'OrdinalEncoder') continue;
    const attr = (name: string) => {
      const a = node.attributes?.find(a => a.name === name);
      const tensor = a?.tensor ?? (a?.tensor_ref && entries?.find(e => e.id === a.tensor_ref?.id)?.dense);
      return tensor ? [...tensorToData(tensor).data] : a?.strings ?? a?.ints;
    };
    const values = attr('categories')?.map(String);
    if (!values?.length) continue;
    const offsets = attr('category_offsets');
    const bounds = offsets?.map(Number) ?? [0, values.length];
    const groups = bounds.slice(1).map((end, i) => values.slice(bounds[i], end));
    const inputs = node.inputs ?? [];
    inputs.forEach(({ name }, i) => {
      if (!name) return;
      const key = name.field ?? name.value;
      if (inputs.length === 1) lists.set(key, groups);
      else if (groups[i]) lists.set(key, [groups[i]]);
    });
  }
  return { lists, imputed };
}

function choicesFor(feature: Feature | undefined, encoded: string[] | undefined, bool: boolean): Choice[] {
  const domain = feature?.domain?.discrete?.values;
  if (domain?.length) {
    return domain.flatMap(entry => {
      const raw = scalarValue(entry.value);
      if (raw === undefined || entry.property === 'INVALID' || entry.property === 'MISSING') return [];
      const value = String(raw);
      return [{ value, label: entry.description || value }];
    });
  }
  if (bool) return [{ value: 'true', label: 'True' }, { value: 'false', label: 'False' }];
  return (encoded ?? []).map(value => ({ value, label: value }));
}

export function formFields(model: OMLEModel): Field[] {
  const { lists, imputed } = inputMetadata(model.nodes ?? [], model.tensor_entries);
  const fields: Field[] = [];
  for (const input of model.inputs ?? []) {
    const dtype = input.type?.dtype ?? 'FLOAT64';
    const shape = input.type?.shape?.map(Number) ?? [];
    const basket = dtype === 'STRING' && shape.length === 2 && shape[1] <= 0;
    const width = basket ? 1 : shape[1] ?? 1;
    if (shape.length > 2 || shape[0] > 1 || !Number.isSafeInteger(width) || width < 1 || width > 4096) {
      throw new Error(`Use Debug for ${input.name} with shape [${shape.join(', ')}].`);
    }
    const columns = expandFeatures(input.features ?? [], width);
    for (let i = 0; i < width; i++) {
      const feature = shape.length <= 1 ? input.features?.[0] : columns[i]?.feature;
      const label = shape.length <= 1 ? input.name : columns[i]?.name ?? (width === 1 ? input.name : `${input.name}[${i}]`);
      const encoded = lists.get(input.name)?.[i] ?? lists.get(label)?.[0];
      fields.push({
        input, column: i, label, feature,
        kind: basket ? 'basket' : dtype === 'STRING' ? 'text' : /^U?INT/.test(dtype) ? 'integer' : 'number',
        choices: choicesFor(feature, encoded, dtype === 'BOOL'),
        imputed: imputed.has(input.name) && dtype.startsWith('FLOAT'),
      });
    }
  }
  return fields;
}

// Use the shortest decimal that round-trips to the stored float32. Keep the
// original sample in the draft so editing another input never rounds this one.
export function displayValue(field: Field, raw: string): string {
  if (field.input.type?.dtype !== 'FLOAT32' || field.choices.length || !raw) return raw;
  const n = Number(raw);
  if (String(n) !== raw || Math.fround(n) !== n) return raw;
  for (let digits = 1; digits <= 9; digits++) {
    const candidate = Number(n.toPrecision(digits));
    if (Math.fround(candidate) === n) return String(candidate);
  }
  return raw;
}

export function sampleValues(model: OMLEModel, fields: Field[], index: number): string[] {
  const tensors = sampleInputs(model, index);
  const data = new Map(Object.entries(tensors).map(([name, tensor]) => [name, tensorToData(tensor).data]));
  return fields.map(({ input, column, choices, kind, imputed }) => {
    const values = data.get(input.name);
    if (kind === 'basket') return values?.join(', ') ?? '';
    if (imputed && Number.isNaN(values?.[column])) return '';
    return String(values?.[column] ?? choices[0]?.value ?? (kind === 'text' ? '' : 0));
  });
}

function validateField(field: Field, raw: string): string | undefined {
  if (field.imputed && raw === '') return;
  if (field.choices.length && !field.choices.some(c => c.value === raw)) return 'Choose a listed value.';
  if (field.kind === 'basket') return raw.split(',').some(item => item.trim()) ? undefined : 'Enter at least one item.';
  if (raw.trim() === '' && !field.choices.length) return 'Required';
  if (field.kind === 'text' || field.input.type?.dtype === 'BOOL') return;
  const value = Number(raw);
  if (!Number.isFinite(value)) return 'Enter a finite number.';
  if (field.kind === 'integer') {
    if (!Number.isSafeInteger(value)) return 'Enter a whole number within the safe integer range.';
    const dtype = field.input.type!.dtype;
    const unsigned = dtype.startsWith('U');
    const limit = 2 ** (Number(dtype.replace(/^U?INT/, '')) - (unsigned ? 0 : 1));
    const min = unsigned ? 0 : -limit;
    if (value < min || value >= limit) return `Enter a value from ${min} to ${Math.min(limit - 1, Number.MAX_SAFE_INTEGER)}.`;
  }
  const intervals = field.feature?.domain?.continuous?.intervals;
  if (!intervals?.length) return;
  const ranges = intervals.map(interval => {
    const lo = Number(scalarValue(interval.left_margin) ?? -Infinity);
    const hi = Number(scalarValue(interval.right_margin) ?? Infinity);
    const openLeft = interval.closure?.startsWith('OPEN');
    const openRight = interval.closure?.endsWith('OPEN');
    const valid = (openLeft ? value > lo : value >= lo) && (openRight ? value < hi : value <= hi);
    return { valid, label: `${openLeft ? '(' : '['}${lo}, ${hi}${openRight ? ')' : ']'}` };
  });
  if (!ranges.some(r => r.valid)) return 'Expected ' + ranges.map(r => r.label).join(' or ');
}

// Plain arrays keep the live engine input identical after a JSON round trip to Debug.
export function formPayload(model: OMLEModel, fields: Field[], values: string[]) {
  const errors = fields.map((field, i) => validateField(field, values[i]));
  if (errors.some(Boolean)) return { errors, payload: null, message: 'Check the highlighted fields.' };
  const payload: Record<string, { dtype: string; shape: number[]; data: (string | number | boolean)[] }> = Object.create(null);
  fields.forEach(({ input, kind, imputed }, index) => {
    const dtype = input.type?.dtype ?? 'FLOAT64';
    const raw = values[index];
    const width = input.type?.shape?.[1];
    const tensor = payload[input.name] ??= {
      dtype, shape: width === undefined ? [1] : [1, Number(width)], data: [],
    };
    if (kind === 'basket') {
      tensor.data = raw.split(',').map(s => s.trim()).filter(Boolean);
      tensor.shape = [1, tensor.data.length];
    } else if (imputed && raw === '') {
      // The engine converts numeric arrays to Float64Array. JSON null becomes
      // zero, while "NaN" preserves the missing value for the imputer.
      tensor.data.push('NaN');
    } else {
      tensor.data.push(dtype === 'BOOL' ? raw === 'true' : kind === 'text' ? raw : Number(raw));
    }
  });
  const check = validateInputs(model, payload);
  return { errors, payload: check.valid ? payload : null, message: check.issues[0]?.message };
}
