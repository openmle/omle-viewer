// Small helpers for resolving TensorValue fields from structured model bodies.
// TensorValue is a oneof { tensor | sparse | tensor_ref } introduced to unify
// inline and referenced tensor storage.

import { tensorToData } from '@openmle/omle';
import type { OMLEModel, TensorValue, Tensor } from '@openmle/omle';

// Compact labels for the Viewer only. Model and runtime data keep their OMLE dtypes.
export function formatDtype(dtype?: string): string {
  if (!dtype || dtype === 'DATA_TYPE_UNSPECIFIED') return '';
  if (dtype === 'STRING') return 'STR';
  return dtype.replace(/^FLOAT(?=\d+$)/, 'F').replace(/^(U?)INT(?=\d+$)/, '$1I');
}

export function formatTensorShape(shape?: number[]): string {
  if (!shape) return '—';
  if (!shape.length) return 'scalar';
  return `[${shape.map(d => d <= 0 ? 'N' : d).join('×')}]`;
}

export function tvTensor(
  tv: TensorValue | null | undefined,
  model: OMLEModel | null | undefined,
): Tensor | null {
  if (!tv) return null;
  if (tv.tensor) return tv.tensor;
  if (tv.tensor_ref) {
    const entry = model?.tensor_entries?.find(e => e.id === tv.tensor_ref!.id);
    return entry?.dense ?? null;
  }
  return null;
}

// The TensorEntry id, if the value is stored by reference (for navigation links).
export function tvRefId(tv: TensorValue | null | undefined): string | null {
  return tv?.tensor_ref?.id ?? null;
}

export function tvFloats(
  tv: TensorValue | null | undefined,
  model: OMLEModel | null | undefined,
): number[] | null {
  const t = tvTensor(tv, model);
  if (!t) return null;
  if (t.raw_data && (t.type?.dtype === 'FLOAT32' || t.type?.dtype === 'FLOAT64')) {
    return Array.from(tensorToData(t).data as ArrayLike<number>);
  }
  return t.float64_data ?? t.float32_data ?? null;
}

export function tvShape(
  tv: TensorValue | null | undefined,
  model: OMLEModel | null | undefined,
): number[] {
  const t = tvTensor(tv, model);
  return t?.type?.shape?.map(Number) ?? [];
}
