import type { CategoricalNaiveBayes, CovarianceType, Tree, TreePathStep } from '@openmle/omle';

export function pageIndices(size: number, offset: number, limit: number) {
  return Array.from({ length: Math.min(limit, size - offset) }, (_, i) => offset + i);
}

// Offsets are per feature. A count array does not require a trailing sentinel.
export function categoryRanges(cat: CategoricalNaiveBayes, stride: number) {
  const offsets = cat.category_offset ?? [];
  const counts = cat.category_count ?? [];
  const length = counts.length || offsets.length - Number(offsets[offsets.length - 1] === stride);
  let next = 0;
  return Array.from({ length }, (_, i) => {
    const start = offsets[i] ?? next;
    const count = counts[i] ?? (offsets[i + 1] ?? stride) - start;
    next = start + count;
    return { start, count: Math.max(0, Math.min(count, stride - start)) };
  });
}

// Extract a per-feature variance without materializing a second covariance tensor.
export function varianceAt(data: number[], type: CovarianceType | undefined, width: number, cluster: number, feature: number) {
  if (type === 'SPHERICAL') return data[cluster];
  const index = cluster * width + feature;
  return data[type === 'DIAGONAL' ? index : index * width + feature];
}

// A trace contains the splits only. Include the final edge and leaf on the canvas.
export function decisionNodes(tree: Tree, path: TreePathStep[]) {
  const nodes = new Set(path.map(step => step.nodeIndex));
  const last = path[path.length - 1];
  if (last) {
    const offset = tree.children_offset?.[last.nodeIndex] ?? 0;
    const child = tree.children_index?.[offset + (last.goLeft ? 0 : 1)];
    if (child !== undefined && tree.node_kind?.[child] === 'LEAF') nodes.add(child);
  } else if (tree.node_kind?.[0] === 'LEAF') nodes.add(0);
  return nodes;
}
