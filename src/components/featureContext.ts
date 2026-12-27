import type { Node, OMLEModel, NameRef } from '@openmle/omle';
import { inputFeatureRows, modelFeatures } from '../modelFeatures.ts';
import { expandRange } from './graph/layout.ts';
import { tvShape } from './shared/tensorValue.ts';

// Infer the expected number of input columns from the node's own parameter tensors
// (e.g. coefficient shape for Linear). Returns 0 if not determinable.
function inferNodeExpectedInputCols(model: OMLEModel, node: Node): number {
  if (node.linear) {
    const shape = tvShape(node.linear.coefficients, model);
    if (shape.length >= 2) return shape[1];
    if (shape.length === 1) return shape[0];
  }
  if (node.neural_network) {
    const firstLayer = node.neural_network.layers?.[0];
    const shape = tvShape(firstLayer?.weights, model);
    if (shape.length >= 2) return shape[1];
  }
  if (node.tree_ensemble || node.tree) {
    const trees = node.tree_ensemble?.trees ?? (node.tree ? [node.tree] : []);
    let maxFeat = -1;
    for (const tree of trees) {
      for (const f of tree.split_feature ?? []) {
        if (f > maxFeat) maxFeat = f;
      }
    }
    if (maxFeat >= 0) return maxFeat + 1;
  }
  return 0;
}

function inputs(node: Node): NameRef[] {
  return (node.inputs ?? []).flatMap(input => input.name ? [input.name]
    : input.range ? expandRange(input.range).map(value => ({ value })) : []);
}

// Resolve each input in node order. A model can mix raw columns and transformed
// tensors, so the model-wide schema is not the index space used by a split.
export function resolveFeatureContext(model: OMLEModel, node: Node) {
  const raw = inputFeatureRows(modelFeatures(model));
  const producers = new Map<string, Node>();
  for (const producer of model.nodes ?? []) {
    for (const output of producer.outputs ?? []) producers.set(output.name, producer);
  }
  const refs = inputs(node);
  const inputLabel = refs.length === 1 && producers.has(refs[0].value) ? refs[0].value : null;

  function columns(ref: NameRef, fallback = 0, depth = 0): string[] {
    const { value: name, field } = ref;
    if (field) return [field];
    const producer = producers.get(name);
    const output = producer?.outputs?.find(o => o.name === name);
    if (!producer) {
      const rows = raw.get(name);
      if (rows?.length) return rows.map(row => row.name);
    }
    const shape = (output ?? model.inputs?.find(i => i.name === name))?.type?.shape ?? [];
    const width = shape.length === 1 ? 1 : Number(shape[shape.length - 1] ?? 0);
    if (output?.field_names?.length) return output.field_names;

    if (producer && depth < 10) {
      const upstream = inputs(producer);
      if (producer.op === 'Concat') {
        const labels = upstream.flatMap(input => columns(input, 0, depth + 1));
        if (labels.length && (width <= 0 || labels.length === width)) return labels;
      }
      if (upstream.length === 1 && ['Cast', 'StandardScaler', 'MinMaxScaler', 'Imputer', 'RobustScaler'].includes(producer.op ?? '')) {
        const labels = columns(upstream[0], width > 0 ? width : fallback, depth + 1);
        if (width <= 0 || labels.length === width) return labels;
      }
    }
    const parameter = producer?.attributes?.find(a => a.tensor?.type?.shape?.length === 1);
    const count = width > 0 ? width : Number(parameter?.tensor?.type?.shape?.[0] ?? fallback);
    return count > 1 ? Array.from({ length: count }, (_, i) => name + i) : [name];
  }

  const names: string[] = [];
  const tooltips: string[] = [];
  for (const ref of refs) {
    const fallback = refs.length === 1 ? inferNodeExpectedInputCols(model, node) : 0;
    for (const name of columns(ref, fallback)) {
      names.push(name);
      tooltips.push(ref.field || (producers.has(ref.value) && !name.startsWith(ref.value))
        ? ref.value + '.' + name : name);
    }
  }
  return { names, tooltips, inputLabel };
}
