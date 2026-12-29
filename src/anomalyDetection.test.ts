import { modelEntry } from './modelViewer.ts';
import { describe, expect, it } from 'vitest';
import { Engine, type Node, type OMLEModel, type Tree } from '@openmle/omle';
import { capturedInput, detectorName, detectorParameters, isolationPath, isolationTrace } from './anomalyDetection.ts';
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
    expect(left).toEqual({ path: new Set([0, 1]), length: 1, leaf: 1,
      splits: [{ nodeIndex: 0, feature: 0, value: 3, threshold: 3, left: true }] });
    expect(right).toEqual({ path: new Set([0, 2]), length: 2.5, leaf: 2,
      splits: [{ nodeIndex: 0, feature: 0, value: 4, threshold: 3, left: false }] });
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

  it('normalizes all trees including those beyond the 64 visible bars', () => {
    const other = { ...tree, children_index: [2, 1] };
    const detector: Node = {
      ...node, outputs: [...node.outputs!, { name: 'decision_value', role: 'TRANSFORMED_VALUE' }],
      anomaly_detection: {
        isolation_forest: { trees: [...Array(64).fill(tree), other], max_samples: 128, offset: { double_value: -0.9 } },
      },
    };
    const { steps } = new Engine({ ...model, nodes: [detector], outputs: detector.outputs }).runWithSteps({
      X: { type: { dtype: 'FLOAT64', shape: [2, 1] }, float64_data: [3, 4] },
    });
    const step = steps[0];
    for (const row of [0, 1]) {
      const trace = isolationTrace(detector, model, step, row)!;
      expect(trace.paths).toHaveLength(65);
      expect(trace.paths[64]!.leaf).toBe(row === 0 ? 2 : 1);
      expect(trace.summary!.total).toBe(row === 0 ? 66.5 : 161);
      expect(trace.summary!.maxSamples).toBe(128);
      expect(trace.summary!.reference).toBeCloseTo(8.85843, 5);
      expect(trace.summary!.mean).toBe(row === 0 ? (64 + 2.5) / 65 : (64 * 2.5 + 1) / 65);
      expect(trace.summary!.score).toBe(step.outputs.anomaly_score.data![row]);
      expect(trace.summary!.decision).toBe(step.outputs.decision_value.data![row]);
      expect(trace.summary!.decision < 0 ? -1 : 1).toBe(step.outputs.prediction.data![row]);
    }
  });

  it('uses the threshold when the forest has no offset and preserves a zero decision', () => {
    const step = new Engine(model).runWithSteps({
      X: { type: { dtype: 'FLOAT64', shape: [1, 1] }, float64_data: [3] },
    }).steps[0];
    const detector = { ...node, anomaly_detection: {
      threshold: { double_value: -0.5 }, isolation_forest: { trees: [tree], max_samples: 2 },
    } };
    expect(isolationTrace(detector, model, step, 0)?.summary)
      .toEqual({ total: 1, mean: 1, maxSamples: 2, reference: 1, score: -0.5, offset: -0.5, decision: 0 });
  });

  it('never calculates a forest score from partial paths, missing inputs or invalid sample counts', () => {
    const step = new Engine(model).runWithSteps({
      X: { type: { dtype: 'FLOAT64', shape: [1, 1] }, float64_data: [3] },
    }).steps[0];
    expect(isolationTrace(node, model, step, 1)).toBeNull();
    const forest = (trees: Tree[], max_samples: number) =>
      ({ ...node, anomaly_detection: { isolation_forest: { trees, max_samples } } });
    const trace = isolationTrace(forest([tree, { ...tree, leaf_value: undefined }], 2), model, step, 0);
    expect(trace?.paths.map(p => p?.length)).toEqual([1, undefined]);
    expect(trace?.summary).toBeNull();
    expect(isolationTrace(forest([tree], 1), model, step, 0)?.summary).toBeNull();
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
