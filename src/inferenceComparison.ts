import { scalarValue, type OMLEModel, type OutputSpec, type TensorData } from '@openmle/omle';
import { displayValue, type Field } from './inferenceForm.ts';

// Treat a retyped, shortened float32 sample and equivalent numeric spellings
// as the original value. An empty input must stay distinct from zero.
export function isOriginal(field: Field, raw: string, original: string): boolean {
  if (raw === original) return true;
  if (!raw || !original || field.choices.length || (field.kind !== 'integer' && field.kind !== 'number')) return false;
  return Number(raw) === Number(original) || Number(raw) === Number(displayValue(field, original));
}

export function sliderRange(field: Field) {
  const ranges = field.feature?.domain?.continuous?.intervals;
  if (ranges?.length !== 1 || field.choices.length || (field.kind !== 'integer' && field.kind !== 'number')) return;
  const range = ranges[0];
  let min = Number(scalarValue(range.left_margin));
  let max = Number(scalarValue(range.right_margin));
  if (!Number.isFinite(min) || !Number.isFinite(max)) return;
  const leftOpen = range.closure?.startsWith('OPEN');
  const rightOpen = range.closure?.endsWith('OPEN');
  if (field.kind === 'integer') {
    min = leftOpen ? Math.floor(min) + 1 : Math.ceil(min);
    max = rightOpen ? Math.ceil(max) - 1 : Math.floor(max);
  } else {
    // A range input includes its endpoints. Keep the thumbs inside open bounds.
    const inset = (max - min) / 1000;
    if (leftOpen) min += inset;
    if (rightOpen) max -= inset;
  }
  if (max > min) return { min, max, step: field.kind === 'integer' ? 1 : 'any' };
}

function outputTarget(model: OMLEModel, spec?: OutputSpec) {
  return model.targets?.find(t => t.name === spec?.binding?.target_name) ?? model.targets?.[0];
}

export function probabilityRows(model: OMLEModel, spec: OutputSpec, tensor: TensorData, original?: TensorData) {
  const target = outputTarget(model, spec);
  const labels = [spec.binding?.values?.map(scalarValue), spec.field_names, target?.class_labels?.map(scalarValue)]
    .find(list => list?.length === tensor.data.length);
  // Match by model column before sorting. The winning class can change.
  return [...tensor.data].map((value, i) => ({
    label: String(labels?.[i] ?? i), i, value: Number(value), before: original?.data[i],
  })).sort((a, b) => b.value - a.value);
}

export function numericChange(before: number, after: number, probability = false) {
  const diff = after - before;
  if (!Number.isFinite(diff)) return '—';
  if (diff === 0) return probability ? '0 pp' : '0';
  const sign = diff > 0 ? '+' : '−';
  const abs = Math.abs(diff);
  if (probability) return sign + (abs < 0.001 ? '<0.1' : (abs * 100).toFixed(1)) + ' pp';
  return sign + Number(abs.toPrecision(5));
}

export function outputChange(model: OMLEModel, spec: OutputSpec | undefined, original: TensorData, tensor: TensorData) {
  const before = original.data[0];
  const after = tensor.data[0];
  const target = outputTarget(model, spec);
  const isClass = spec?.role === 'PREDICTION' &&
    (target?.kind === 'MULTICLASS' || target?.kind === 'BINARY') &&
    (target.class_labels?.length
      ? target.class_labels.some(label => scalarValue(label) === before) && target.class_labels.some(label => scalarValue(label) === after)
      : !tensor.dtype.startsWith('FLOAT'));
  if (!isClass && spec?.role !== 'ENTITY_ID' && original.data.length === 1 && tensor.data.length === 1 &&
      typeof before === 'number' && typeof after === 'number') {
    return numericChange(before, after);
  }
  return original.data.length === tensor.data.length && [...tensor.data].every((v, i) => v === original.data[i])
    ? 'Same' : 'Changed';
}
