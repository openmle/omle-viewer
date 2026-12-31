// Generates a plausible random inference input payload from the model schema.
// Uses dtype, shape, and feature domain/discrete values to produce realistic data.

import type { OMLEModel, Scalar, ValueDomain } from '@openmle/omle';
import { scalarValue } from '@openmle/omle';
import { isAssociationRules, readRules } from './associationRules.ts';
import type { Field } from './inferenceForm.ts';
import { expandFeatures, modelFeatures, type FlatFeature } from './modelFeatures.ts';

// ── Helpers ───────────────────────────────────────────────────────────────────

function toNum(s: Scalar | undefined | null): number | undefined {
  const v = scalarValue(s ?? undefined);
  return typeof v === 'number' ? v : typeof v === 'boolean' ? (v ? 1 : 0) : undefined;
}

function isIntDtype(dtype: string): boolean {
  return dtype.startsWith('INT') || dtype.startsWith('UINT');
}

function isStringDtype(dtype: string): boolean {
  return dtype === 'STRING' || dtype === 'BYTES';
}

function isBoolDtype(dtype: string): boolean {
  return dtype === 'BOOL';
}

// ── Single value generator ────────────────────────────────────────────────────

function generateScalar(dtype: string, domain?: ValueDomain, featureName?: string): number | string | boolean {
  // String / bytes
  if (isStringDtype(dtype)) {
    if (domain?.discrete?.values?.length) {
      const valid = domain.discrete.values.filter(v => v.property !== 'INVALID' && v.property !== 'MISSING');
      if (valid.length) {
        const pick = valid[Math.floor(Math.random() * valid.length)];
        const v = scalarValue(pick.value);
        return typeof v === 'string' ? v : String(v ?? '');
      }
    }
    return featureName ?? 'value';
  }

  // Boolean
  if (isBoolDtype(dtype)) {
    if (domain?.discrete?.values?.length) {
      const valid = domain.discrete.values.filter(v => v.property !== 'INVALID' && v.property !== 'MISSING');
      if (valid.length) {
        const pick = valid[Math.floor(Math.random() * valid.length)];
        return Boolean(toNum(pick.value) ?? Math.random() > 0.5);
      }
    }
    return Math.random() > 0.5;
  }

  // Numeric — discrete domain
  if (domain?.discrete?.values?.length) {
    const valid = domain.discrete.values.filter(v => v.property !== 'INVALID' && v.property !== 'MISSING');
    if (valid.length) {
      const pick = valid[Math.floor(Math.random() * valid.length)];
      return toNum(pick.value) ?? 0;
    }
  }

  // Numeric — continuous interval
  if (domain?.continuous?.intervals?.length) {
    const interval = domain.continuous.intervals[0];
    const lower = toNum(interval.left_margin);
    const upper = toNum(interval.right_margin);
    const left = Number.isFinite(lower) ? lower : undefined;
    const right = Number.isFinite(upper) ? upper : undefined;
    const lo = left ?? (right ?? 1) - 1;
    const hi = right ?? lo + 1;
    const openLeft = interval.closure?.startsWith('OPEN');
    const openRight = interval.closure?.endsWith('OPEN');
    if (isIntDtype(dtype)) {
      const min = openLeft && left != null ? Math.floor(lo) + 1 : Math.ceil(lo);
      const max = openRight && right != null ? Math.ceil(hi) - 1 : Math.floor(hi);
      return min + Math.floor(Math.random() * (max - min + 1));
    }
    const value = lo + Math.random() * (hi - lo);
    const rounded = Math.round(value * 1000) / 1000;
    // Rounding can land on an excluded endpoint or outside a narrow interval.
    if ((openLeft ? rounded <= lo : rounded < lo) || (openRight ? rounded >= hi : rounded > hi)) {
      return (lo + hi) / 2;
    }
    return rounded;
  }

  // Default fallback
  if (isIntDtype(dtype)) return Math.floor(Math.random() * 10);
  return Math.round(Math.random() * 1000) / 1000;
}

// ── Generate value for one input ──────────────────────────────────────────────

function generateValue(
  dtype: string,
  shape: number[],
  columns: FlatFeature[],
): unknown {
  // Resolve batch dimension: treat -1/0 as 1
  const dims = shape.map(d => (Number(d) <= 0 ? 1 : Number(d)));

  // Scalar (no shape or all dims resolved to 1 with empty rank)
  if (dims.length === 0) {
    return generateScalar(dtype, columns[0]?.feature.domain, columns[0]?.name);
  }

  // 1-D vector
  if (dims.length === 1) {
    const n = dims[0];
    return Array.from({ length: n }, (_, i) => {
      const col = columns[i] ?? columns[0];
      return generateScalar(dtype, col?.feature.domain, col?.name);
    });
  }

  // 2-D matrix: [rows, cols]  — generate as nested array
  const [rows, cols] = dims;
  return Array.from({ length: rows }, () =>
    Array.from({ length: cols }, (_, ci) => {
      const col = columns[ci] ?? columns[0];
      return generateScalar(dtype, col?.feature.domain, col?.name);
    }),
  );
}

// ── Public API ────────────────────────────────────────────────────────────────

function generateBasket(model: OMLEModel, name: string) {
  const node = model.nodes?.find(n => isAssociationRules(n) && n.inputs?.[0]?.name?.value === name);
  const data = node && readRules(node);
  if (data && 'rules' in data && data.rules.length) {
    return data.rules[Math.floor(Math.random() * data.rules.length)].antecedent;
  }
  return ['value-' + Math.floor(Math.random() * 1000)];
}

// The form also knows about choices inferred from encoders and represents a
// variable-width basket as a single comma-separated field.
export function generateFormValues(model: OMLEModel, fields: Field[]): string[] {
  return fields.map(({ input, choices, kind, feature }) => {
    if (choices.length) return choices[Math.floor(Math.random() * choices.length)].value;
    if (kind === 'basket') return generateBasket(model, input.name).join(', ');
    if (kind === 'text') return 'value-' + Math.floor(Math.random() * 1000);
    return String(generateScalar(input.type?.dtype ?? 'FLOAT64', feature?.domain));
  });
}

export function generateSampleInput(model: OMLEModel): string {
  const obj: Record<string, unknown> = {};
  const features = modelFeatures(model);
  for (const inp of model.inputs ?? []) {
    const dtype = inp.type?.dtype ?? 'FLOAT32';
    const shape = (inp.type?.shape ?? []).map(Number);
    if (dtype === 'STRING' && shape.length === 2 && shape[0] <= 1 && shape[1] <= 0) {
      const data = generateBasket(model, inp.name);
      obj[inp.name] = { dtype, shape: [1, data.length], data };
      continue;
    }
    // The input's own features: its columns' domains shape the sample values.
    const cols = expandFeatures(features.filter(f => f.source === inp.name).map(f => f.feature));
    obj[inp.name] = generateValue(dtype, shape, cols);
  }

  return JSON.stringify(obj, null, 2);
}
