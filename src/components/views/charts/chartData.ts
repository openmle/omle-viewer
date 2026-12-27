import type { Tree } from '@openmle/omle';

export interface Bar { label: string; value: number }

export function splitCounts(trees: Tree[], names: string[], mode: 'all' | 'roots' | 'trees'): Bar[] {
  const counts = new Map<number, number>();
  for (const tree of trees) {
    const seen = new Set<number>();
    const kinds = tree.node_kind ?? [];
    for (let i = 0; i < kinds.length; i++) {
      if (mode === 'roots' && i > 0) break;
      const f = tree.split_feature?.[i];
      if (kinds[i] !== 'BRANCH' || f == null || f < 0 || (mode === 'trees' && seen.has(f))) continue;
      counts.set(f, (counts.get(f) ?? 0) + 1);
      if (mode === 'trees') seen.add(f);
    }
  }
  return Array.from(counts, ([f, value]) => ({ label: names[f] ?? 'f' + f, value }));
}

export function extent(values: number[]): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (lo > hi) return [0, 1];
  const pad = lo === hi ? Math.abs(lo) * .1 || 1 : (hi - lo) * .08;
  return [lo - pad, hi + pad];
}

export function gaussianDensity(x: number, mean: number, variance: number) {
  return Math.exp(-((x - mean) ** 2) / (2 * variance)) / Math.sqrt(2 * Math.PI * variance);
}

// Include the endpoints when downsampling matrices ordered by class.
export function sampleRows(total: number, limit = 1500) {
  const count = Math.min(total, limit);
  return Array.from({ length: count }, (_, i) => Math.round(i * (total - 1) / Math.max(1, count - 1)));
}
