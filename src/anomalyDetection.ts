import { scalarToNumber, tensorToData, type AnomalyDetection, type Node, type OMLEModel, type StepSnapshot, type Tree } from '@openmle/omle';
import { expandRange } from './components/graph/layout.ts';
import { tvTensor } from './components/shared/tensorValue.ts';

export function detectorName(ad: AnomalyDetection) {
  if (ad.isolation_forest) return 'Isolation Forest';
  if (ad.one_class_svm) return 'One-Class SVM';
  if (ad.linear_one_class_svm) return 'Linear One-Class SVM';
  if (ad.local_outlier_factor) return 'Local Outlier Factor';
  if (ad.elliptic_envelope) return 'Elliptic Envelope';
  return 'Anomaly Detection';
}

export function detectorParameters(ad: AnomalyDetection) {
  const kernel = ad.one_class_svm?.kernel_svm;
  const linear = ad.linear_one_class_svm;
  const envelope = ad.elliptic_envelope;
  return [
    { label: 'Support vectors', value: kernel?.support_vectors, columns: true },
    { label: 'Dual coefficients', value: kernel?.dual_coefficients },
    { label: 'Coefficients', value: linear?.coefficients, vector: true },
    { label: 'Intercept', value: linear?.intercept ?? kernel?.intercept },
    { label: 'Reference samples', value: ad.local_outlier_factor?.reference_samples, columns: true },
    { label: 'Location', value: envelope?.location, vector: true },
    { label: 'Covariance', value: envelope?.covariance, columns: true, rows: true },
    { label: 'Precision', value: envelope?.precision, columns: true, rows: true },
  ].filter(p => p.value);
}

// Snapshots cap each tensor independently. A partial feature row cannot determine a path.
export function capturedInput(node: Node, step: StepSnapshot, row: number): number[] | null {
  const values: number[] = [];
  const inputs = (node.inputs ?? []).flatMap(input => input.range
    ? expandRange(input.range).map(value => ({ value, field: undefined })) : [input.name]);
  for (const name of inputs) {
    if (!name || name.field) return null;
    const input = step.inputs[name.value];
    if (!input?.data || row >= input.shape[0]) return null;
    const width = input.shape.slice(1).reduce((a, b) => a * b, 1);
    if (width <= 0 || (row + 1) * width > input.data.length) return null;
    for (let i = 0; i < width; i++) {
      const v = input.data[row * width + i];
      if (typeof v !== 'number' || !Number.isFinite(v)) return null;
      values.push(v);
    }
  }
  return values.length ? values : null;
}

// Isolation trees use binary <= splits. The exported leaf value already includes
// the adjustment for samples that share a leaf, so it can be fractional.
export function isolationPath(tree: Tree, model: OMLEModel | null, input: number[]) {
  const thresholds = tvTensor(tree.split_threshold, model);
  const leaves = tvTensor(tree.leaf_value, model);
  const split = thresholds && tensorToData(thresholds).data;
  const path = new Set<number>();
  const splits: { nodeIndex: number; feature: number; value: number; threshold: number; left: boolean }[] = [];
  let index = 0;
  while (tree.node_kind?.[index] && !path.has(index)) {
    path.add(index);
    if (tree.node_kind[index] === 'LEAF') {
      const length = leaves ? Number(tensorToData(leaves).data[index]) : NaN;
      return Number.isFinite(length) && length >= 0 ? { path, splits, leaf: index, length } : null;
    }
    const feature = tree.split_feature?.[index];
    const threshold = Number(split?.[index]);
    const offset = tree.children_offset?.[index];
    if (feature == null || !Number.isFinite(input[feature]) || !Number.isFinite(threshold) ||
        offset == null || offset < 0 || tree.children_count?.[index] !== 2 ||
        (tree.split_op?.[index] && tree.split_op[index] !== 'LESS_OR_EQUAL')) return null;
    const value = input[feature];
    const left = value <= threshold;
    splits.push({ nodeIndex: index, feature, value, threshold, left });
    index = tree.children_index?.[offset + (left ? 0 : 1)] ?? -1;
  }
  return null;
}

export type IsolationPath = NonNullable<ReturnType<typeof isolationPath>>;

export const EULER_GAMMA = 0.5772156649015329;

// Match the reference engine's c(n). The same adjustment for observations
// sharing a leaf is already included in each stored leaf value.
export function isolationTrace(node: Node, model: OMLEModel | null, step: StepSnapshot, row: number) {
  const forest = node.anomaly_detection?.isolation_forest;
  const input = capturedInput(node, step, row);
  if (!forest?.trees?.length || !input) return null;
  const paths = forest.trees.map(tree => isolationPath(tree, model, input));
  const complete = paths.filter((p): p is IsolationPath => p !== null);
  const n = forest.max_samples ?? 0;
  const reference = n <= 1 ? 0 : n === 2 ? 1 : 2 * (Math.log(n - 1) + EULER_GAMMA) - 2 * (n - 1) / n;
  // Never interpret an incomplete forest as a smaller ensemble.
  if (complete.length !== paths.length || !(reference > 0)) return { paths, summary: null };
  const total = complete.reduce((sum, p) => sum + p.length, 0);
  const mean = total / paths.length;
  const score = -Math.pow(2, -mean / reference);
  const offsetValue = forest.offset ?? node.anomaly_detection?.threshold;
  const offset = offsetValue ? scalarToNumber(offsetValue) : 0;
  const decision = score - offset;
  return { paths, summary: { total, mean, maxSamples: n, reference, score, offset, decision } };
}
