import { expandFeatures, exprTree, type Expression, type InputSpec, type Node, type OMLEModel, type TensorType } from '@openmle/omle';
import { isTransformation, viewerKind } from '../../modelViewer.ts';
import { encoderGroups, mapSlots } from '../../transformations.ts';
import { polynomialTerms, projectionMatrix } from '../../featureTransforms.ts';
import { compositePorts, expandRange } from './layout.ts';

// Keep links to the preceding slots, not a copy of every original feature at
// every output. Dense transforms can share a single group of dependencies.
interface Slot {
  name: string;
  parents: Slot[];
  possible?: boolean;
}
interface Port { name: string; slots: Slot[] }
interface Stage {
  node: Node;
  path: string[];
  inputs: Port[];
  outputs: Port[];
  model: boolean;
}
export interface FeatureIndex {
  sources: Port[];
  stages: Stage[];
}
export interface TraceTarget { nodeName: string; compositePath: string[]; index: number }
export type FeatureChoice = TraceTarget | { source: string; index: number };

function width(type?: TensorType) {
  const shape = type?.shape;
  if (!shape?.length) return 0;
  return shape.slice(1).reduce((n, d) => d > 0 ? n * d : 0, 1);
}

const aligned = new Set(['Cast', 'MapValues', 'Concat', 'Imputer', 'StandardScaler', 'MinMaxScaler', 'MaxAbsScaler',
  'RobustScaler', 'Bucketizer', 'Discretizer', 'QuantileTransformer', 'PowerTransformer',
  'NormContinuous', 'LabelEncoder', 'OrdinalEncoder']);

function dependencies(model: OMLEModel, node: Node, inputs: Port[]) {
  const kind = viewerKind(node);
  const flat = inputs.flatMap(input => input.slots);
  if (kind && aligned.has(kind)) return flat.map(slot => [slot]);
  if (kind === 'TakeSlots' || kind === 'OneHotEncoder' || kind === 'TargetEncoder') {
    let index = 0;
    const slots = inputs.flatMap(input => input.slots.map(({ name }, column) =>
      ({ index: index++, source: input.name, column, name, value: undefined })));
    if (kind === 'TakeSlots') {
      const { outputs } = mapSlots(node, slots);
      if (outputs.length && outputs.every(o => o.source)) return outputs.map(o => [flat[o.source!.index]]);
    } else {
      const groups = encoderGroups(model, node, slots);
      if (groups.length === flat.length) {
        return groups.flatMap(g => Array.from({ length: g.count }, () => [flat[g.index]]));
      }
    }
  }
  if (kind === 'PolynomialFeatures') {
    const result = polynomialTerms(model, node, flat.length);
    if (result && !result.limited && result.width === flat.length) {
      return result.terms.map(t => t.factors.map(f => flat[f.index]));
    }
  }
  if (kind === 'PCA' || kind === 'TruncatedSVD' || kind === 'projection' || kind === 'SparsePCA') {
    const matrix = projectionMatrix(model, node);
    if (matrix?.width === flat.length) {
      return matrix.components.map((_, i) => flat.filter((_, j) => Number(matrix.data[i * flat.length + j]) !== 0));
    }
  }
  if (kind === 'Normalizer') return flat.map(() => flat);
  if (kind === 'Derive') {
    const attr = node.attributes?.find(a => a.name === 'expr');
    const expr = attr && exprTree(attr);
    if (!expr) return;
    function refs(e: Expression): Slot[] {
      if (!e.ref) return (e.apply?.arguments ?? []).flatMap(refs);
      // Several inputs may read fields of one value: look through all of them.
      const { value, field } = e.ref;
      const slots = [...new Set(inputs.filter(p => p.name === value).flatMap(p => p.slots))];
      return slots.filter(s => !field || s.name === field);
    }
    return [refs(expr)];
  }
}

// A file need not list its nodes in execution order: each runs once the values
// it reads exist (a field reference reads its value). Nodes whose inputs never
// appear keep their place at the end.
function executionOrder(nodes: Node[], initial: Iterable<string>): Node[] {
  const available = new Set(initial);
  const remaining = [...nodes];
  const ordered: Node[] = [];
  const reads = (node: Node) => (node.inputs ?? []).flatMap(i =>
    i.name ? [i.name.value] : i.range ? expandRange(i.range) : []);
  for (let changed = true; changed && remaining.length;) {
    changed = false;
    for (let i = 0; i < remaining.length; i++) {
      const node = remaining[i];
      if (!reads(node).every(n => available.has(n))) continue;
      ordered.push(node);
      for (const out of node.outputs ?? []) available.add(out.name);
      remaining.splice(i--, 1);
      changed = true;
    }
  }
  return [...ordered, ...remaining];
}

// Feature declarations can be sparse, out of order, or a named range.
export function sourceColumns(input: InputSpec) {
  const columns = new Map<number, string>();
  if ((input.type?.shape?.length ?? 0) > 1) {
    for (const feature of expandFeatures(input.features ?? [])) {
      if (feature.name) columns.set(feature.index ?? 0, feature.name);
    }
  }
  return columns;
}

// Enter composites with their local names, then
// publish the actual child slots under the enclosing output aliases.
export function buildFeatureIndex(model: OMLEModel): FeatureIndex {
  const rows = new Map((model.inputs ?? []).map(input => [input.name, sourceColumns(input)]));
  // Shapes come from the loaded file. Avoid allocating arbitrary tensor sizes.
  let remaining = 500000;
  function reserve(count: number) {
    remaining -= count;
    if (!Number.isSafeInteger(count) || count < 0 || remaining < 0) throw new Error('Too many slots to trace');
  }
  const sources: Port[] = (model.inputs ?? []).map(input => {
    const labels = rows.get(input.name);
    let count = width(input.type);
    if (!count) {
      count = 1;
      labels?.forEach((_, i) => { count = Math.max(count, i + 1); });
    }
    reserve(count);
    const slots = Array.from({ length: count }, (_, i) => ({
      name: labels?.get(i) ?? (count === 1 ? input.name : input.name + '[' + i + ']'), parents: [],
    }));
    return { name: input.name, slots };
  });
  const stages: Stage[] = [];
  // A matrix input's features name its columns, which a node reads by field
  // (a slot of that name); they are not values of their own.
  function visit(nodes: Node[], path: string[], values: Map<string, Slot[]>) {
    for (const node of executionOrder(nodes, values.keys())) {
      const inputs = (node.inputs ?? []).flatMap(input => {
        const refs = input.name ? [input.name] : input.range ? expandRange(input.range).map(value => ({ value, field: '' })) : [];
        return refs.map(({ value: name, field }) => {
          const slots = values.get(name) ?? [];
          return { name, slots: field ? slots.filter(slot => slot.name === field) : slots };
        });
      });
      const all = inputs.flatMap(i => i.slots);
      const kind = viewerKind(node);
      const isModel = !!kind && !isTransformation(kind);
      const outputs: Port[] = [];
      const stage = { node, inputs, outputs, path, model: isModel };
      if (node.composite) {
        const ports = compositePorts(node);
        const inner = new Map(ports.inputs.map((p, i) => [p.internal, inputs[i].slots]));
        visit(node.composite.nodes ?? [], [...path, node.name], inner);
        for (const port of ports.outputs) {
          const fields = node.outputs?.find(o => o.name === port.external)?.field_names;
          const innerSlots = inner.get(port.internal) ?? [];
          reserve(innerSlots.length);
          const slots = innerSlots.map((slot, i) =>
            ({ name: fields?.[i] ?? slot.name, parents: [slot] }));
          values.set(port.external, slots);
          outputs.push({ name: port.external, slots });
        }
        stages.push(stage);
        continue;
      }
      stages.push(stage);
      const specs = node.outputs ?? [];
      const links = dependencies(model, node, inputs);
      const sizes = specs.map(o => width(o.type) || o.field_names?.length || (specs.length === 1 && links?.length) || 1);
      const mapped = links && links.length === sizes.reduce((a, b) => a + b, 0) && inputs.every(i => i.slots.length);
      let offset = 0;
      specs.forEach((out, i) => {
        reserve(sizes[i]);
        const slots = Array.from({ length: sizes[i] }, (_, j) => {
          const parents = mapped ? links[offset + j] : all;
          return { name: out.field_names?.[j] ?? (parents.length === 1 ? parents[0].name : out.name + '[' + j + ']'),
            parents, possible: !mapped };
        });
        offset += sizes[i];
        values.set(out.name, slots);
        outputs.push({ name: out.name, slots });
      });
    }
  }
  visit(model.nodes ?? [], [], new Map(sources.map(p => [p.name, p.slots])));
  return { sources, stages };
}

export function sameScope(a: string[], b: string[]) {
  return a.length === b.length && a.every((name, i) => b[i] === name);
}

export function targetStage(index: FeatureIndex, target: TraceTarget) {
  return index.stages.find(s => s.node.name === target.nodeName && sameScope(s.path, target.compositePath));
}

export function slotRanges(indices: number[]) {
  const ranges: string[] = [];
  for (let i = 0; i < indices.length; i++) {
    const start = indices[i];
    while (indices[i + 1] === indices[i] + 1) i++;
    ranges.push(start === indices[i] ? String(start) : start + '–' + indices[i]);
  }
  return ranges.join(', ');
}

export function traceFeature(index: FeatureIndex, choice: FeatureChoice) {
  const target = 'nodeName' in choice ? targetStage(index, choice) : undefined;
  const origin = 'source' in choice ? index.sources.find(p => p.name === choice.source)?.slots[choice.index]
    : target?.inputs.flatMap(p => p.slots)[choice.index];
  const reached = new Set<Slot>();
  if (origin) reached.add(origin);
  if (target) {
    // Set iteration also visits newly inserted ancestors.
    const seen = new Set<Slot[]>();
    for (const slot of reached) {
      if (seen.has(slot.parents)) continue;
      seen.add(slot.parents);
      for (const parent of slot.parents) reached.add(parent);
    }
  } else {
    const seen = new Map<Slot[], boolean>();
    for (const stage of index.stages) {
      for (const output of stage.outputs) {
        for (const slot of output.slots) {
          if (!seen.has(slot.parents)) seen.set(slot.parents, slot.parents.some(s => reached.has(s)));
          if (seen.get(slot.parents)) reached.add(slot);
        }
      }
    }
  }
  const matching = (ports: Port[]) => ports.flatMap(p => {
    const indices = p.slots.flatMap((s, i) => reached.has(s) ? [i] : []);
    return indices.length ? [{ name: p.name, indices }] : [];
  });
  const stages = index.stages.flatMap(stage => {
    const inputs = matching(stage.inputs);
    const outputs = matching(stage.outputs);
    if (stage !== target && (!outputs.length || !inputs.length)) return [];
    const possible = !stage.model && !stage.node.composite &&
      stage.outputs.some(o => o.slots.some(slot => reached.has(slot) && slot.possible));
    const positions = stage === target ? [choice.index] : stage.inputs.flatMap(p => p.slots).flatMap((s, i) => reached.has(s) ? [i] : []);
    return [{ ...stage, inputs, outputs, positions, possible }];
  });
  return { sources: matching(index.sources), stages, origin };
}
