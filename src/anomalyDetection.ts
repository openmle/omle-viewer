import { tensorToData, type AnomalyDetection, type Node, type OMLEModel, type StepSnapshot, type Tree } from '@openmle/omle';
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
  for (const { name } of node.inputs ?? []) {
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
  let index = 0;
  while (tree.node_kind?.[index] && !path.has(index)) {
    path.add(index);
    if (tree.node_kind[index] === 'LEAF') {
      const length = leaves ? Number(tensorToData(leaves).data[index]) : NaN;
      return Number.isFinite(length) ? { path, length } : null;
    }
    const feature = tree.split_feature?.[index];
    const threshold = Number(split?.[index]);
    const offset = tree.children_offset?.[index];
    if (feature == null || !Number.isFinite(input[feature]) || !Number.isFinite(threshold) ||
        offset == null || offset < 0 || tree.children_count?.[index] !== 2 ||
        (tree.split_op?.[index] && tree.split_op[index] !== 'LESS_OR_EQUAL')) return null;
    index = tree.children_index?.[offset + (input[feature] <= threshold ? 0 : 1)] ?? -1;
  }
  return null;
}
