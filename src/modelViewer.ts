import type { Node } from '@openmle/omle';
import { isAssociationRules } from './associationRules.ts';

const textTitles = {
  CountVectorizer: 'Term counts',
  TfIdfTransformer: 'TF-IDF weights',
  Tokenizer: 'Tokenization',
  RegexTokenizer: 'Regex tokenization',
  NGram: 'N-grams',
  StopWordsRemover: 'Stop words',
  HashingVectorizer: 'Token hashing',
  Word2Vec: 'Word embeddings',
};

const coreTitles = {
  Derive: 'Derived expression',
  Concat: 'Concatenate features',
  TakeSlots: 'Select features',
  Cast: 'Type conversion',
  WeightedSum: 'Weighted sum',
  WeightedAverage: 'Weighted average',
  WeightedMedian: 'Weighted median',
  MajorityVote: 'Majority vote',
  WeightedMajorityVote: 'Weighted majority vote',
  SAMMEVote: 'SAMME voting',
  SoftVote: 'Soft voting',
};

const transformationTitles = {
  ...coreTitles,
  ...textTitles,
  Normalizer: 'Row normalization',
  PowerTransformer: 'Power transformation',
  NormContinuous: 'Piecewise linear mapping',
  SplineTransformer: 'Spline basis',
  LabelEncoder: 'Label encoding',
  TargetEncoder: 'Target encoding',
  LabelBinarizer: 'Label indicators',
  MultiLabelBinarizer: 'Multi-label indicators',
  FeatureHasher: 'Feature hashing',
  FastICA: 'Independent components',
  FactorAnalysis: 'Factor analysis',
  KernelPCA: 'Kernel PCA',
  SparsePCA: 'Sparse PCA',
  NMF: 'Nonnegative matrix factorization',
  LatentDirichletAllocation: 'Topic distribution',
  MissingIndicator: 'Missing value indicators',
  KNNImputer: 'Nearest neighbor imputation',
  StandardScaler: 'Standard scaler',
  MinMaxScaler: 'Min-max scaler',
  MaxAbsScaler: 'Max absolute scaler',
  RobustScaler: 'Robust scaler',
  QuantileTransformer: 'Quantile transformation',
  Bucketizer: 'Bucket boundaries',
  Discretizer: 'Interval mapping',
  OneHotEncoder: 'One-hot encoder',
  OrdinalEncoder: 'Ordinal encoder',
  MapValues: 'Value lookup',
  Imputer: 'Missing value imputation',
  PolynomialFeatures: 'Polynomial features',
  projection: 'Linear projection',
  PCA: 'Principal component analysis',
  TruncatedSVD: 'Truncated SVD',
};

export type TransformationKind = keyof typeof transformationTitles;

export function isTransformation(kind: string): kind is TransformationKind {
  return Object.prototype.hasOwnProperty.call(transformationTitles, kind);
}

export const viewerTitles = {
  ...transformationTitles,
  tree: 'Decision tree',
  tree_ensemble: 'Tree ensemble',
  linear: 'Linear model',
  clustering: 'Clustering',
  naive_bayes: 'Naive Bayes',
  svm: 'Support vector machine',
  neural_network: 'Neural network',
  knn: 'Nearest neighbors',
  anomaly_detection: 'Anomaly detection',
  association_rules: 'Association rules',
};

export type ViewerKind = keyof typeof viewerTitles;
export type ModelView = { nodeName: string; compositePath: string[] } & (
  | { kind: 'tree'; treeIndex: number }
  | { kind: Exclude<ViewerKind, 'tree'> }
);

// Spark and scikit-learn can export a projection as a task-free Linear
// node. Never infer a specific algorithm from the node name.
function isProjection(node: Node) {
  if (node.op !== 'Linear' || !node.linear || (node.domain && node.domain !== 'omle.ml')) return false;
  const { task_type, post_transform } = node.linear;
  if (task_type && task_type !== 'TASK_TYPE_UNSPECIFIED') return false;
  if (post_transform && post_transform !== 'IDENTITY' && post_transform !== 'POST_TRANSFORM_UNSPECIFIED') return false;
  if (node.outputs?.length !== 1) return false;
  const [out] = node.outputs;
  if (out.role === 'TRANSFORMED_VALUE') return true;
  if (out.role && out.role !== 'OUTPUT_ROLE_UNSPECIFIED' && out.role !== 'INTERMEDIATE') return false;
  return (out.type?.shape?.[1] ?? 0) > 1;
}

export function viewerKind(node: Node): ViewerKind | undefined {
  if (node.composite) return;
  if (isProjection(node)) return 'projection';
  if (node.op && node.op !== 'projection' && isTransformation(node.op)) {
    const core = Object.prototype.hasOwnProperty.call(coreTitles, node.op);
    const text = Object.prototype.hasOwnProperty.call(textTitles, node.op);
    if (!node.domain || node.domain === (core ? 'omle.core' : text ? 'omle.text' : 'omle.feature')) return node.op;
  }
  if (node.tree_ensemble) return 'tree_ensemble';
  if (node.tree) return 'tree';
  if (node.linear) return 'linear';
  if (node.clustering) return 'clustering';
  if (node.naive_bayes) return 'naive_bayes';
  if (node.svm) return 'svm';
  if (node.neural_network) return 'neural_network';
  if (node.anomaly_detection) return 'anomaly_detection';
  if (isAssociationRules(node)) return 'association_rules';
  if (node.op === 'KNN' && (!node.domain || node.domain === 'omle.ml')) return 'knn';
}

// The inspector and graph must resolve the same node, even in nested pipelines.
export function modelEntry(node: Node, compositePath: string[] = []) {
  if (node.composite) {
    return {
      view: { kind: 'composite' as const, compositePath: [...compositePath, node.name] },
      label: 'Composite: ' + node.name,
    };
  }
  const kind = viewerKind(node);
  if (!kind) return null;
  const nodeName = node.name;
  const view: ModelView = kind === 'tree'
    ? { kind, nodeName, compositePath, treeIndex: 0 }
    : { kind, nodeName, compositePath };
  return { view, label: viewerTitles[kind] + ' · ' + nodeName };
}
