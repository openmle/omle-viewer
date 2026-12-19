// Generates a plausible random inference input payload from the model schema.
// Uses dtype, shape, and feature domain/discrete values to produce realistic data.

import type { OMLEModel, Scalar, ValueDomain } from '@openmle/omle';
import { scalarValue } from '@openmle/omle';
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
    const lo = toNum(interval.left_margin) ?? 0;
    const hi = toNum(interval.right_margin) ?? 1;
    const v = lo + Math.random() * (hi - lo);
    return isIntDtype(dtype) ? Math.round(v) : Math.round(v * 1000) / 1000;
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

export function generateSampleInput(model: OMLEModel): string {
  const obj: Record<string, unknown> = {};
  const features = modelFeatures(model);
  for (const inp of model.inputs ?? []) {
    const dtype = inp.type?.dtype ?? 'FLOAT32';
    const shape = (inp.type?.shape ?? []).map(Number);
    // The input's own features: its columns' domains shape the sample values.
    const cols = expandFeatures(features.filter(f => f.source === inp.name).map(f => f.feature));
    obj[inp.name] = generateValue(dtype, shape, cols);
  }

  return JSON.stringify(obj, null, 2);
}
