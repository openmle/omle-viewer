// A model's features, from its inputs (InputSpec.features), as one list.
//
// Each comes with the input it belongs to. The feature of an [N] input carries
// no name, since it is the input's: here it gets the input's name, so every
// entry can be shown and selected by name. A feature's position in this list
// is how the UI selects it (selection.index).

import type { Feature, OMLEModel } from '@openmle/omle';

export const FEATURE_PREVIEW_SIZE = 10;

export interface ModelFeature {
  feature: Feature;
  /** The input it belongs to. */
  source: string;
}

export function modelFeatures(model?: OMLEModel | null): ModelFeature[] {
  const out: ModelFeature[] = [];
  for (const inp of model?.inputs ?? []) {
    const column = (inp.type?.shape ?? []).length <= 1;
    for (const f of inp.features ?? []) {
      out.push({ feature: column ? { ...f, name: inp.name, range: undefined } : f, source: inp.name });
    }
  }
  return out;
}

// ── Expand feature list ───────────────────────────────────────────────────────

export interface FlatFeature {
  name: string;
  feature: Feature;
}

export function expandFeatures(features: Feature[], limit = Infinity): FlatFeature[] {
  const result: FlatFeature[] = [];
  for (const feat of features) {
    if (result.length >= limit) break;
    if (feat.range) {
      const { prefix, start = 0, end, width = 0 } = feat.range;
      for (let i = Number(start); i < end && result.length < limit; i++) {
        const padded = width > 0 ? String(i).padStart(width, '0') : String(i);
        result.push({ name: `${prefix}${padded}`, feature: feat });
      }
    } else if (feat.name) {
      result.push({ name: feat.name, feature: feat });
    }
  }
  return result;
}

export function featureSource(features: ModelFeature[], selection: { id: string; index?: number }) {
  const entry = selection.index !== undefined
    ? features[selection.index]
    : features.find(({ feature }, i) => (feature.name ?? String(i)) === selection.id);
  return entry?.source;
}

export interface InputFeatureRow extends FlatFeature {
  // A range shares a selection index. Its expanded name identifies the column.
  globalIndex: number;
}

export function inputFeatureRows(features: ModelFeature[], source?: string) {
  const groups = new Map<string, InputFeatureRow[]>();
  features.forEach(({ feature, source: input }, globalIndex) => {
    if (source !== undefined && input !== source) return;
    const rows = groups.get(input) ?? [];
    if (feature.range) {
      for (const column of expandFeatures([feature])) rows.push({ ...column, globalIndex });
    } else {
      rows.push({ feature, name: feature.name ?? String(globalIndex), globalIndex });
    }
    groups.set(input, rows);
  });
  return groups;
}
