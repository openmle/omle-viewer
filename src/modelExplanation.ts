import { Engine, scalarToNumber, type Node, type OMLEModel, type StepSnapshot } from '@openmle/omle';
import { display, vector, type Formula } from './calculation.ts';
import { isolationTrace, detectorName } from './anomalyDetection.ts';
import { tvFloats, tvShape } from './components/shared/tensorValue.ts';
import { attributeValues, cell, type SourceSlot } from './transformations.ts';

// Native explanations describe row zero. Ask the same engine for a single
// different row only when we have every input. A standalone tree can use
// the ensemble adapter with a single, unweighted tree. Linear SVMs use
// the same coefficient layout and score transform as linear models.
export function rowExplanation(model: OMLEModel, node: Node, step: StepSnapshot, row: number) {
  if (!row && step.explain) return step.explain;
  if (!node.tree && !node.svm?.linear && !step.explain) return;
  if (node.tree?.complex_predicates?.length) return;
  const inputs = Object.entries(step.inputs);
  const data = Object.fromEntries(inputs.map(([name, t]) => {
    const width = t.shape.slice(1).reduce((a, b) => a * b, 1);
    const values = t.data?.slice(row * width, (row + 1) * width);
    if (!values || width <= 0 || values.length !== width) return [name, null];
    return [name, { dtype: t.dtype, shape: [1, ...t.shape.slice(1)], data: values }];
  }));
  if (!inputs.length || Object.values(data).some(t => !t)) return;
  let replay = node;
  if (node.tree) {
    replay = { ...node, op: 'TreeEnsemble', tree: undefined,
      tree_ensemble: { trees: [node.tree], task_type: node.tree.task_type, aggregation: 'SUM' } };
  } else if (node.svm?.linear) {
    replay = { ...node, op: 'Linear', svm: undefined,
      linear: { ...node.svm.linear, task_type: node.svm.task_type, post_transform: node.svm.post_transform } };
  }
  try {
    const engine = new Engine({ tensor_entries: model.tensor_entries, nodes: [replay],
      inputs: inputs.map(([name]) => ({ name })), outputs: node.outputs });
    return engine.runWithSteps(data).steps[0]?.explain;
  } catch {
    return;
  }
}

function neighbors(model: OMLEModel, node: Node, slots: SourceSlot[]) {
  const attr = (key: string) => node.attributes?.find(a => a.name === key);
  const metric = attr('metric')?.s ?? 'euclidean';
  const weights = attr('weights')?.s ?? 'uniform';
  const regression = (attr('task_type')?.s ?? attr('task')?.s) === 'regression';
  const k = attr('n_neighbors')?.i ?? 5;
  const radius = attr('neighbor_mode')?.s === 'radius';
  const method = regression ? 'mean' : 'vote';
  const formula = weights + ' ' + method + ' over ' + (radius ? 'neighbors in radius' : k + ' nearest neighbors') + ' · ' + metric;
  const x = attr('train_features');
  const [count, width = 1] = tvShape(x, model);
  const features = tvFloats(x, model);
  if (!features || !count || width !== slots.length || slots.some(s => typeof s.value !== 'number') ||
      !['euclidean', 'manhattan'].includes(metric) || radius) return { formula };
  const targets = attributeValues(model, node, 'train_targets');
  if (targets.length !== count || features.length !== count * width) return { formula };
  const distances = Array.from({ length: count }, (_, i) => {
    let sum = 0;
    for (let j = 0; j < width; j++) {
      const delta = Number(slots[j].value) - features[i * width + j];
      sum += metric === 'euclidean' ? delta * delta : Math.abs(delta);
    }
    return { index: i, distance: metric === 'euclidean' ? Math.sqrt(sum) : sum };
  }).sort((a, b) => a.distance - b.distance).slice(0, k);
  const terms = distances.map(({ index, distance }) => 'Training row ' + (index + 1) +
    ' · distance ' + display(distance) + ' · target ' + display(targets[index]));
  return { formula, terms };
}

function anomaly(node: Node, model: OMLEModel, step: StepSnapshot, row: number): Formula {
  const ad = node.anomaly_detection!;
  const summary = ad.isolation_forest && isolationTrace(node, model, step, row)?.summary;
  const offset = (ad.isolation_forest ?? ad.one_class_svm ?? ad.linear_one_class_svm ??
    ad.local_outlier_factor ?? ad.elliptic_envelope)?.offset ?? ad.threshold;
  const scoreOutput = node.outputs?.find(o => o.role === 'SCORE' && !o.name.includes('decision'));
  const score = scoreOutput && cell(step.outputs[scoreOutput.name], row);
  const bias = offset ? scalarToNumber(offset) : 0;
  const decision = typeof score === 'number' ? score - bias : summary?.decision;
  return (_, name) => {
    const role = node.outputs?.find(o => o.name === name)?.role;
    if (role === 'PREDICTION' || name.includes('prediction')) {
      return { formula: decision === undefined ? 'Negative decision → −1, otherwise +1'
        : display(decision) + (decision < 0 ? ' < 0 · Outlier' : ' ≥ 0 · Inlier') };
    }
    if (name.includes('decision')) return { formula: (score === undefined ? 'Score' : display(score)) + ' − (' + display(bias) + ')' };
    if (summary) return { feature: 'Mean adjusted path / reference length',
      formula: '−2^(−' + display(summary.mean) + ' / ' + display(summary.reference) + ')' };
    return { formula: ad.isolation_forest ? '−2^(−mean path / reference length)' :
      ad.elliptic_envelope ? 'Negative squared Mahalanobis distance' :
      ad.linear_one_class_svm ? 'Weighted input sum + intercept' :
      ad.one_class_svm ? 'Weighted kernel sum + intercept' : detectorName(ad) + ' score' };
  };
}

// Use the original network with an identity output activation to recover
// the logits. This keeps hidden-layer execution in the OMLE engine.
function networkScores(model: OMLEModel, node: Node, slots: SourceSlot[]) {
  const layers = node.neural_network?.layers ?? [];
  const last = layers[layers.length - 1];
  if (!last || slots.some(s => typeof s.value !== 'number')) return;
  const [width] = tvShape(last.weights, model);
  if (!width || !slots.length) return;
  try {
    const engine = new Engine({
      tensor_entries: model.tensor_entries,
      inputs: [{ name: 'x' }], outputs: [{ name: 'z' }],
      nodes: [{
        name: 'scores', domain: 'omle.ml', op: 'NeuralNetwork',
        inputs: [{ name: { value: 'x' } }], outputs: [{ name: 'z' }],
        neural_network: { layers: [...layers.slice(0, -1), { ...last, activation: 'IDENTITY' }] },
      }],
    });
    const data = engine.run({ x: { dtype: 'FLOAT64', shape: [1, slots.length],
      data: slots.map(s => Number(s.value)) } }).z?.data;
    if (data?.length === width) return Array.from(data, Number);
  } catch {
    return;
  }
}

function rbfSum(model: OMLEModel, node: Node, slots: SourceSlot[]) {
  const kernel = node.svm?.kernel;
  if (kernel?.kernel_type !== 'RBF' || kernel.prob_a || slots.some(s => typeof s.value !== 'number')) return;
  const [count, width] = tvShape(kernel.support_vectors, model);
  const vectors = tvFloats(kernel.support_vectors, model);
  const dual = tvFloats(kernel.dual_coefficients, model);
  if (!count || !width || slots.length !== width || vectors?.length !== count * width || dual?.length !== count) return;
  const gamma = kernel.gamma ? scalarToNumber(kernel.gamma) : 1 / width;
  const terms: string[] = [];
  let sum = 0;
  for (let i = 0; i < count; i++) {
    let squared = 0;
    for (let j = 0; j < width; j++) squared += (Number(slots[j].value) - vectors[i * width + j]) ** 2;
    const contribution = dual[i] * Math.exp(-gamma * squared);
    sum += contribution;
    if (i < 100) terms.push('SV ' + i + ' · ' + display(dual[i]) + ' × exp(−' + display(gamma) +
      ' × ' + display(squared) + ') ≈ ' + display(contribution));
  }
  if (count > terms.length) terms.push('Showing the first 100 of ' + count + ' support vectors.');
  return { sum, terms };
}

export function modelCalculations(model: OMLEModel, node: Node, step: StepSnapshot, row: number, slots: SourceSlot[]): Formula {
  if (node.anomaly_detection) return anomaly(node, model, step, row);
  const outputs = node.outputs ?? [];
  const prob = outputs.find(o => o.role === 'PROBABILITY');
  const score = outputs.find(o => o.role === 'SCORE');
  const explain = step.explain;
  const logits = node.neural_network && networkScores(model, node, slots);
  const rbf = node.svm?.kernel && rbfSum(model, node, slots);
  const knn = node.op === 'KNN' && (!node.domain || node.domain === 'omle.ml') ? neighbors(model, node, slots) : null;
  return (column, name) => {
    const role = outputs.find(o => o.name === name)?.role;
    const pred = role === 'PREDICTION';
    if (knn) return role === 'PROBABILITY' ? { ...knn, formula: 'Class weight / total neighbor weight' } : knn;
    if (pred && (node.svm?.kernel?.n_support?.length ?? 0) > 2) return { formula: 'Most pairwise SVM votes' };
    if (pred && prob && (node.linear || node.tree || node.tree_ensemble || node.naive_bayes || node.svm || node.neural_network)) {
      const winner = cell(step.outputs[name], row);
      const p = typeof winner === 'number' ? cell(step.outputs[prob.name], row, winner) : undefined;
      return { formula: 'argmax(' + prob.name + ')' + (p === undefined ? '' : ' · maximum ' + display(p)) };
    }
    const binary = role === 'PROBABILITY' && step.outputs[name]?.shape[1] === 2;
    if (node.linear) {
      const transform = node.linear.post_transform;
      const native = explain?.type === 'linear' ? explain : undefined;
      const single = native?.rawScores.length === 1 || (!native && node.linear.task_type === 'BINARY');
      const idx = single ? 0 : column;
      const raw = native?.rawScores[idx];
      const base = raw === undefined ? 'weighted sum + intercept' : display(raw);
      const link = transform === 'SIGMOID_BINARY' || transform === 'LOGIT' ? 'SIGMOID' : transform;
      let formula = link === 'SOFTMAX' ? 'softmax(' + (native ? vector(native.rawScores) : 'scores') + ')[' + column + ']'
        : link && link !== 'IDENTITY' && link !== 'POST_TRANSFORM_UNSPECIFIED' ? link.toLowerCase() + '(' + base + ')' : base;
      if (binary && single && column === 0) formula = '1 − ' + formula;
      return { feature: 'Weighted sum + intercept', formula };
    }
    if (node.tree || node.tree_ensemble) {
      const forest = node.tree_ensemble;
      const method = forest ? (forest.aggregation ?? 'SUM').toLowerCase().replace(/_/g, ' ') +
        ' over ' + (forest.trees?.length ?? 0) + ' trees' : 'Reached leaf';
      const link = forest?.post_transform;
      let formula = method + (link && link !== 'IDENTITY' ? ' → ' + link.toLowerCase() : '');
      if (explain?.type === 'tree_ensemble' && forest?.aggregation === 'SOFT_VOTE' && !link) {
        const total = explain.trees.reduce((sum, t) =>
          sum + (!forest.tree_group || forest.tree_group[t.treeIndex] === column ? t.weight : 0), 0);
        if (total > 0 && explain.classScores[column] !== undefined) {
          formula = 'Soft vote · ' + display(explain.classScores[column]) + ' / ' + display(total);
        }
      }
      if (binary && column === 0 && explain?.type === 'tree_ensemble' && explain.classScores.length === 1)
        formula = '1 − ' + display(explain.classScores[0]);
      return { formula };
    }
    if (node.naive_bayes) {
      const log = explain?.type === 'naive_bayes' ? explain.classLogScores[column] : undefined;
      return { feature: 'Log prior + feature log likelihoods', formula:
        'Normalize class scores' + (log === undefined ? '' : ' · log score ' + display(log)) };
    }
    if (node.clustering) {
      const mixture = !!node.clustering.gaussian_mixture;
      return { formula: outputs[0]?.name === name ? mixture ? 'Highest posterior probability' : 'Closest centroid'
        : mixture ? 'Normalized component likelihood' : 'Distance to centroid ' + column };
    }
    if (node.svm) {
      if (pred && score && node.svm.task_type === 'BINARY') {
        const d = cell(step.outputs[score.name], row);
        return { formula: typeof d === 'number' ? display(d) + (d >= 0 ? ' ≥ 0' : ' < 0') : 'Compare decision score with zero' };
      }
      const kernel = node.svm.kernel;
      if (pred && node.svm.linear && node.svm.task_type === 'MULTICLASS') return { formula: 'Highest decision score' };
      const weights = explain?.type === 'linear' ? null : tvFloats(node.svm.linear?.coefficients, model);
      const terms = weights?.length === slots.length ? slots.map((s, i) =>
        s.name + ' · ' + display(s.value) + ' × ' + display(weights[i])) : undefined;
      const bias = tvFloats(kernel?.intercept ?? node.svm.linear?.intercept, model)?.[column] ?? 0;
      const method = kernel ? 'Weighted ' + (kernel.kernel_type ?? 'RBF') + ' kernel sum' : 'Weighted input sum';
      const intercept = (bias < 0 ? ' − ' : ' + ') + display(Math.abs(bias));
      if (rbf) return { feature: method, formula: display(rbf.sum) + intercept, terms: rbf.terms };
      return { formula: method + intercept + (kernel?.prob_a ? ' → calibration' : ''), terms };
    }
    if (node.neural_network) {
      const layers = node.neural_network.layers ?? [];
      const terms = layers.map((layer, i) => {
        const [out, input] = tvShape(layer.weights, model);
        return 'Layer ' + (i + 1) + ' · ' + input + ' → ' + out + ' · ' + (layer.activation ?? 'IDENTITY').toLowerCase() + '(W × x + b)';
      });
      const feature = layers.map(l => (l.activation ?? 'IDENTITY').toLowerCase()).join(' → ');
      if (!logits) return { formula: feature + ' · unit ' + column, terms };
      const index = logits.length === 1 ? 0 : column;
      const last = layers[layers.length - 1].activation ?? 'IDENTITY';
      const raw = display(logits[index]);
      let formula = last === 'SOFTMAX' ? 'softmax(scores)[' + index + '] · score ' + raw
        : last.toLowerCase() + '(' + raw + ')';
      if (binary && logits.length === 1 && column === 0) formula = '1 − ' + formula;
      terms.push('Output layer scores ' + vector(logits));
      return { formula, feature, terms };
    }
    return undefined;
  };
}
