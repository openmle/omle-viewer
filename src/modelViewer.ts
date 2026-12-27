import type { Node } from '@openmle/omle';
import { isAssociationRules } from './associationRules.ts';

export const viewerTitles = {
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

export function viewerKind(node: Node): ViewerKind | undefined {
  if (node.composite) return;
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
  const kind = viewerKind(node);
  if (!kind) return null;
  const nodeName = node.name;
  const view: ModelView = kind === 'tree'
    ? { kind, nodeName, compositePath, treeIndex: 0 }
    : { kind, nodeName, compositePath };
  return { view, label: viewerTitles[kind] + ' · ' + nodeName };
}
