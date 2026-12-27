import { modelEntry } from './modelViewer.ts';
import { describe, expect, it } from 'vitest';
import { Engine, type Node, type OMLEModel, type Tree } from '@openmle/omle';
import { capturedInput, detectorName, detectorParameters, isolationPath } from './anomalyDetection.ts';
import { findNodeAtPath, getBodyType, getIcon } from './components/graph/layout.ts';

const tree: Tree = {
  node_kind: ['BRANCH', 'LEAF', 'LEAF'],
  split_feature: [0], split_op: ['LESS_OR_EQUAL'],
  split_threshold: { tensor_ref: { id: 'limits' } },
  children_offset: [0], children_count: [2], children_index: [1, 2],
  leaf_value: { tensor: { type: { dtype: 'FLOAT64', shape: [3] }, float64_data: [0, 1, 2.5] } },
};
const node: Node = {
  name: 'detector', op: 'AnomalyDetection', domain: 'omle.ml',
  inputs: [{ name: { value: 'X' } }],
  outputs: [{ name: 'anomaly_score', role: 'SCORE' }, { name: 'prediction', role: 'PREDICTION' }],
  anomaly_detection: { isolation_forest: { trees: [tree], max_samples: 2, offset: { double_value: -0.4 } } },
};
const model: OMLEModel = {
  inputs: [{ name: 'X', type: { dtype: 'FLOAT64', shape: [-1, 1] } }],
  nodes: [node], outputs: node.outputs,
  tensor_entries: [{ id: 'limits', dense: { type: { dtype: 'FLOAT64', shape: [1] }, float64_data: [3] } }],
};

describe('Anomaly detection', () => {
  it('resolves a nested detector even when the outer scope repeats its name', () => {
    const { view } = modelEntry(node, ['scope'])!;
    if (view.kind !== 'anomaly_detection') throw Error('wrong view');
    const nodes = [{ name: node.name }, { name: 'scope', composite: { nodes: [node] } }];
    expect(findNodeAtPath(nodes, view.compositePath, view.nodeName)).toBe(node);
    expect(getBodyType(node)).toBe('AnomalyDetection');
    expect(getIcon(node)).toBe('🔍');
    expect(detectorName(node.anomaly_detection!)).toBe('Isolation Forest');
  });

  it('follows the engine at the threshold and preserves adjusted leaf lengths', () => {
    const { steps } = new Engine(model).runWithSteps({
      X: { type: { dtype: 'FLOAT64', shape: [2, 1] }, float64_data: [3, 4] },
    });
    const step = steps[0];
    const left = isolationPath(tree, model, capturedInput(node, step, 0)!);
    const right = isolationPath(tree, model, capturedInput(node, step, 1)!);
    expect(left).toEqual({ path: new Set([0, 1]), length: 1 });
    expect(right).toEqual({ path: new Set([0, 2]), length: 2.5 });
    expect(step.outputs.prediction.data).toEqual([-1, 1]);
    expect(step.outputs.anomaly_score.data).toEqual([left, right].map(p => -(2 ** -p!.length)));
  });

  it('reads inputs in model order and never traces an incomplete row', () => {
    const step = {
      nodeId: 'node:detector', nodeName: 'detector', outputs: {}, durationMs: 0, warnings: [],
      inputs: {
        Y: { dtype: 'FLOAT64', shape: [2], data: [3, 6] },
        X: { dtype: 'FLOAT64', shape: [2, 2], data: [1, 2, 4] },
      },
    };
    const multi = { ...node, inputs: [{ name: { value: 'X' } }, { name: { value: 'Y' } }] };
    expect(capturedInput(multi, step, 0)).toEqual([1, 2, 3]);
    expect(capturedInput(multi, step, 1)).toBeNull();
    expect(capturedInput(multi, step, 2)).toBeNull();
  });

  it('stops at cycles, missing references and unrecognized split operators', () => {
    expect(isolationPath({ ...tree, children_index: [0, 1] }, model, [1])).toBeNull();
    expect(isolationPath(tree, {}, [1])).toBeNull();
    expect(isolationPath({ ...tree, split_op: ['IN_SET'] }, model, [1])).toBeNull();
  });

  it('exposes only available parameters for each detector variant', () => {
    const v = tree.leaf_value!;
    const labels = (ad: Parameters<typeof detectorParameters>[0]) => detectorParameters(ad).map(p => p.label);
    expect(labels({ one_class_svm: { kernel_svm: { support_vectors: v, dual_coefficients: v } } }))
      .toEqual(['Support vectors', 'Dual coefficients']);
    expect(labels({ linear_one_class_svm: { coefficients: v, intercept: v } })).toEqual(['Coefficients', 'Intercept']);
    expect(labels({ local_outlier_factor: { reference_samples: v } })).toEqual(['Reference samples']);
    expect(labels({ elliptic_envelope: { location: v, covariance: v, precision: v } }))
      .toEqual(['Location', 'Covariance', 'Precision']);
    expect(labels({})).toEqual([]);
  });
});
