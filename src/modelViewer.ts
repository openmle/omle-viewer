import type { Node, TaskType } from '@openmle/omle';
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
  projection: 'Linear transform',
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

// The 0.6.2 declarations predate the TRANSFORM value used by newer models.
export const TRANSFORM_TASK = 'TRANSFORM' as TaskType;

// A Linear whose task_type is TRANSFORM is a linear transform (a PCA
// projection, a DCT, random features), not a model. Which algorithm it came
// from is in its omle.source.class, never inferred from the node name.
function isProjection(node: Node) {
  return node.op === 'Linear' && node.linear?.task_type === TRANSFORM_TASK
    && (!node.domain || node.domain === 'omle.ml');
}

export type NodeSource = { framework?: string; className?: string; shortName?: string; step?: string };

/** The source step a node was converted from (Node.metadata omle.source.*). */
export function nodeSource(node: Node): NodeSource | undefined {
  const m = node.metadata ?? {};
  const className = m['omle.source.class'] || undefined;
  const step = m['omle.source.step'] || undefined;
  const framework = m['omle.source.framework'] || undefined;
  if (!className && !framework) return;
  return { framework, className, shortName: className?.split('.').pop(), step };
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
  const source = nodeSource(node)?.shortName;
  return { view, label: viewerTitles[kind] + (source ? ` (${source})` : '') + ' · ' + nodeName };
}
