import { describe, expect, it } from 'vitest';
import type { Node, OMLEModel } from '@openmle/omle';
import { modelEntry, nodeSource, TRANSFORM_TASK, viewerTitles, type ViewerKind } from './modelViewer.ts';
import { resolveFeatureContext } from './components/featureContext.ts';
import { formatNumber } from './components/shared/formatNumber.ts';
import { splitCondition } from './components/shared/treeSplit.ts';
import { tvFloats } from './components/shared/tensorValue.ts';

describe('model navigation', () => {
  const examples: Record<ViewerKind, Partial<Node>> = {
    Normalizer: { op: 'Normalizer', domain: 'omle.feature' },
    PowerTransformer: { op: 'PowerTransformer', domain: 'omle.feature' },
    NormContinuous: { op: 'NormContinuous', domain: 'omle.feature' },
    SplineTransformer: { op: 'SplineTransformer', domain: 'omle.feature' },
    LabelEncoder: { op: 'LabelEncoder', domain: 'omle.feature' },
    TargetEncoder: { op: 'TargetEncoder', domain: 'omle.feature' },
    LabelBinarizer: { op: 'LabelBinarizer', domain: 'omle.feature' },
    MultiLabelBinarizer: { op: 'MultiLabelBinarizer', domain: 'omle.feature' },
    FeatureHasher: { op: 'FeatureHasher', domain: 'omle.feature' },
    FastICA: { op: 'FastICA', domain: 'omle.feature' },
    FactorAnalysis: { op: 'FactorAnalysis', domain: 'omle.feature' },
    KernelPCA: { op: 'KernelPCA', domain: 'omle.feature' },
    SparsePCA: { op: 'SparsePCA', domain: 'omle.feature' },
    NMF: { op: 'NMF', domain: 'omle.feature' },
    LatentDirichletAllocation: { op: 'LatentDirichletAllocation', domain: 'omle.feature' },
    MissingIndicator: { op: 'MissingIndicator', domain: 'omle.feature' },
    KNNImputer: { op: 'KNNImputer', domain: 'omle.feature' },
    Tokenizer: { op: 'Tokenizer', domain: 'omle.text' },
    RegexTokenizer: { op: 'RegexTokenizer', domain: 'omle.text' },
    NGram: { op: 'NGram', domain: 'omle.text' },
    StopWordsRemover: { op: 'StopWordsRemover', domain: 'omle.text' },
    HashingVectorizer: { op: 'HashingVectorizer', domain: 'omle.text' },
    Word2Vec: { op: 'Word2Vec', domain: 'omle.text' },
    WeightedSum: { op: 'WeightedSum', domain: 'omle.core' },
    WeightedAverage: { op: 'WeightedAverage', domain: 'omle.core' },
    WeightedMedian: { op: 'WeightedMedian', domain: 'omle.core' },
    MajorityVote: { op: 'MajorityVote', domain: 'omle.core' },
    WeightedMajorityVote: { op: 'WeightedMajorityVote', domain: 'omle.core' },
    SAMMEVote: { op: 'SAMMEVote', domain: 'omle.core' },
    SoftVote: { op: 'SoftVote', domain: 'omle.core' },
    StandardScaler: { op: 'StandardScaler', domain: 'omle.feature' },
    MinMaxScaler: { op: 'MinMaxScaler', domain: 'omle.feature' },
    MaxAbsScaler: { op: 'MaxAbsScaler', domain: 'omle.feature' },
    RobustScaler: { op: 'RobustScaler', domain: 'omle.feature' },
    QuantileTransformer: { op: 'QuantileTransformer', domain: 'omle.feature' },
    CountVectorizer: { op: 'CountVectorizer', domain: 'omle.text' },
    TfIdfTransformer: { op: 'TfIdfTransformer', domain: 'omle.text' },
    Bucketizer: { op: 'Bucketizer', domain: 'omle.feature' },
    Discretizer: { op: 'Discretizer', domain: 'omle.feature' },
    OneHotEncoder: { op: 'OneHotEncoder', domain: 'omle.feature' },
    OrdinalEncoder: { op: 'OrdinalEncoder', domain: 'omle.feature' },
    Cast: { op: 'Cast', domain: 'omle.core' },
    Imputer: { op: 'Imputer', domain: 'omle.feature' },
    MapValues: { op: 'MapValues', domain: 'omle.feature' },
    PolynomialFeatures: { op: 'PolynomialFeatures', domain: 'omle.feature' },
    PCA: { op: 'PCA', domain: 'omle.feature' },
    TruncatedSVD: { op: 'TruncatedSVD', domain: 'omle.feature' },
    projection: { op: 'Linear', linear: { task_type: TRANSFORM_TASK, coefficients: {} }, outputs: [{ name: 'z', role: 'TRANSFORMED_VALUE' }] },
    Derive: { op: 'Derive', domain: 'omle.core' },
    Concat: { op: 'Concat', domain: 'omle.core' },
    TakeSlots: { op: 'TakeSlots', domain: 'omle.core' },
    tree: { tree: {} },
    tree_ensemble: { tree_ensemble: {} },
    linear: { linear: { coefficients: {} } },
    svm: { svm: {} },
    clustering: { clustering: {} },
    naive_bayes: { naive_bayes: { class_log_priors: {} } },
    neural_network: { neural_network: {} },
    anomaly_detection: { anomaly_detection: {} },
    association_rules: { op: 'AssociationRules' },
    knn: { op: 'KNN' },
  };
  for (const kind of Object.keys(examples) as ViewerKind[]) {
    it('opens ' + kind + ' in the selected composite', () => {
      const node = { name: 'predict', domain: 'omle.ml', ...examples[kind] };
      const entry = modelEntry(node, ['pipeline', 'inner']);
      expect(entry?.view).toEqual({
        kind, nodeName: 'predict', compositePath: ['pipeline', 'inner'],
        ...(kind === 'tree' ? { treeIndex: 0 } : {}),
      });
      expect(entry?.label).toContain(viewerTitles[kind]);
    });
  }
  it('opens a composite graph from its parent scope without changing the parent path', () => {
    const parent = ['pipeline'];
    const node = { name: 'prep', composite: { nodes: [{ name: 'scale' }] } };
    expect(modelEntry(node)?.view).toEqual({ kind: 'composite', compositePath: ['prep'] });
    expect(modelEntry(node, parent)?.view).toEqual({ kind: 'composite', compositePath: ['pipeline', 'prep'] });
    expect(parent).toEqual(['pipeline']);
  });

  it('opens the nested graph even when the composite shares a model operator name', () => {
    expect(modelEntry({ name: 'x', op: 'AssociationRules', composite: {} })?.view.kind).toBe('composite');
  });

  it('leaves unsupported transforms and custom operators on the graph', () => {
    expect(modelEntry({ name: 'x', op: 'Concat', domain: 'custom' })).toBeNull();
    expect(modelEntry({ name: 'x', op: 'OneHotEncoder', domain: 'omle.core' })).toBeNull();
    expect(modelEntry({ name: 'x', op: 'Split' })).toBeNull();
    expect(modelEntry({ name: 'x', op: 'Identity' })).toBeNull();
    expect(modelEntry({ name: 'x', op: 'Bucketizer', domain: 'custom' })).toBeNull();
    expect(modelEntry({ name: 'x', op: 'CountVectorizer', domain: 'omle.feature' })).toBeNull();
    expect(modelEntry({ name: 'x', op: 'TfIdfTransformer', domain: 'custom' })).toBeNull();
    expect(modelEntry({ name: 'x', op: 'QuantileTransformer', domain: 'omle.text' })).toBeNull();
    expect(modelEntry({ name: 'x', op: 'KNN', domain: 'custom' })).toBeNull();
  });
});

describe('feature labels', () => {
  const model: OMLEModel = {
    inputs: [
      { name: 'X', type: { dtype: 'FLOAT32', shape: [-1, 2] }, features: [
        { range: { prefix: 'col', width: 2, start: 2, end: 4 } },
      ] },
      { name: 'age', type: { dtype: 'FLOAT32', shape: [-1] }, features: [{}] },
    ],
    nodes: [
      { name: 'cast', op: 'Cast', inputs: [{ name: { value: 'X' } }], outputs: [{ name: 'double' }] },
      { name: 'scale', outputs: [{ name: 'scaled', field_names: ['a', 'b'] }] },
    ],
  };
  it('orders each raw input independently and retains range padding', () => {
    expect(resolveFeatureContext(model, { name: 'fit', inputs: [
      { name: { value: 'age' } }, { name: { value: 'X' } },
    ] }).names).toEqual(['age', 'col02', 'col03']);
  });
  it('preserves the original names through a cast', () => {
    expect(resolveFeatureContext(model, { name: 'fit', inputs: [{ name: { value: 'double' } }] }))
      .toEqual({ names: ['col02', 'col03'], tooltips: ['double.col02', 'double.col03'], inputLabel: 'double' });
  });
  it('respects a selected field and qualified names of intermediate columns', () => {
    expect(resolveFeatureContext(model, { name: 'fit', inputs: [
      { name: { value: 'X', field: 'col03' } }, { name: { value: 'scaled' } },
    ] })).toEqual({ names: ['col03', 'a', 'b'], tooltips: ['X.col03', 'scaled.a', 'scaled.b'], inputLabel: null });
  });
});

it('preserves integer digits and scientific exponents', () => {
  expect([0, 10, 1000, -1200, 1e-10, 0.123456].map(formatNumber))
    .toEqual(['0', '10', '1000', '-1200', '1.000e-10', '0.1235']);
});

it('reads raw encoded float tensors by reference', () => {
  expect(tvFloats({ tensor_ref: { id: 'weights' } }, { tensor_entries: [{ id: 'weights',
    dense: { type: { dtype: 'FLOAT32', shape: [2] }, raw_data: 'AACAPwAAAEA=' },
  }] })).toEqual([1, 2]);
});

it('uses the categorical set at the split offset instead of a numeric threshold', () => {
  expect(splitCondition({ split_op: ['IN_SET'], category_set: [0, 2, 4],
    category_set_offset: [1], category_set_count: [2] }, 0, 0)).toBe('∈ {2, 4}');
  expect(splitCondition({ split_op: ['IS_MISSING'] }, 0, 0)).toBe('is missing');
  expect(splitCondition({ split_op: ['LESS_OR_EQUAL'] }, 0, 1000)).toBe('≤ 1000');
});

describe('node source', () => {
  const pca = {
    name: 'pca_pca', op: 'Linear', domain: 'omle.ml',
    linear: { task_type: TRANSFORM_TASK, coefficients: {} },
    metadata: { 'omle.source.framework': 'sklearn', 'omle.source.class': 'sklearn.decomposition.PCA',
      'omle.source.step': 'pca' },
  };
  it('reads omle.source.* and names the class in the viewer label', () => {
    expect(nodeSource(pca)).toEqual({ framework: 'sklearn', className: 'sklearn.decomposition.PCA',
      shortName: 'PCA', step: 'pca' });
    expect(modelEntry(pca)?.label).toBe('Linear transform (PCA) · pca_pca');
  });
  it('keeps a framework or class on its own and excludes step-only labels', () => {
    expect(nodeSource({ name: 'n', metadata: { 'omle.source.framework': 'spark' } })?.framework).toBe('spark');
    expect(nodeSource({ name: 'n', metadata: { 'omle.source.class': 'org.apache.spark.ml.feature.ImputerModel' } })
      ?.shortName).toBe('ImputerModel');
    expect(nodeSource({ name: 'n', metadata: { 'omle.source.step': 'prep' } })).toBeUndefined();
  });
  it('is absent without source entries', () => {
    expect(nodeSource({ name: 'n', metadata: { 'vendor.x': 'y' } })).toBeUndefined();
    expect(modelEntry({ ...pca, metadata: {} })?.label).toBe('Linear transform · pca_pca');
  });
});
