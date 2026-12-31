import type { Node } from '@openmle/omle';
import { viewerKind, type ViewerKind } from '../../modelViewer.ts';
import { NeuralNetworkIconHtml, TreeEnsembleIconHtml } from './OMLEIcon.tsx';

export function modelIcon(kind: ViewerKind | undefined, size: number) {
  switch (kind) {
    case 'tree_ensemble': return <TreeEnsembleIconHtml size={size} />;
    case 'neural_network': return <NeuralNetworkIconHtml size={size} />;
    case 'association_rules': return '🛒';
    case 'tree': return '🌳';
    case 'linear':
    case 'projection': return 'Σ';
    case 'svm': return '⊗';
    case 'naive_bayes': return '🎲';
    case 'clustering': return '🔵';
    case 'anomaly_detection': return '🔍';
    case 'knn': return '⊙';
    default: return '⚙';
  }
}

export function nodeIcon(node: Node, size = 18) {
  return node.composite ? '📦' : modelIcon(viewerKind(node), size);
}
