import { tensorToData, type Node, type OMLEModel, type SerializedTensor } from '@openmle/omle';
import { tvTensor } from './components/shared/tensorValue.ts';
import { attributeValues, cell, type Cell, type SourceSlot } from './transformations.ts';

function scalar(node: Node, name: string): Cell {
  const a = node.attributes?.find(a => a.name === name);
  return a?.f64 ?? a?.f32 ?? a?.i ?? a?.s ?? (a?.b === undefined ? undefined : Number(a.b));
}

function missing(v: Cell) {
  return v === null || Number.isNaN(v);
}

export function conversionRows(model: OMLEModel, node: Node, slots: SourceSlot[], output?: SerializedTensor, row = 0) {
  const fills = attributeValues(model, node, 'fill_tensor');
  const constant = scalar(node, 'fill_value');
  const labels = node.outputs?.[0]?.field_names;
  return Array.from({ length: Math.max(fills.length, slots.length, labels?.length ?? 0) }, (_, index) => {
    const input = slots[index]?.value;
    const result = cell(output, row, index);
    const known = input !== undefined && result !== undefined;
    const changed = known && !Object.is(input, result);
    const inputName = slots[index]?.name ?? 'Feature ' + index;
    const outputName = labels?.[index] || undefined;
    const name = node.op === 'Cast' ? outputName ?? inputName : inputName;
    return { index, name, outputName, input, result, known, changed, missing: missing(input),
      fill: fills.length ? fills[index] : constant };
  });
}

export function lookupRows(model: OMLEModel, node: Node, input: Cell) {
  const keys = attributeValues(model, node, 'keys');
  const values = attributeValues(model, node, 'values');
  if (!keys.length || keys.length !== values.length) return;
  const match = input === undefined || missing(input) ? -1 : keys.indexOf(input);
  return {
    entries: keys.map((key, index) => ({ index, key, value: values[index], matched: index === match })),
    fallback: scalar(node, 'default_value'), missing: scalar(node, 'map_missing_to'),
    rule: input === undefined ? undefined : missing(input) ? 'Missing input' : match < 0 ? 'Default' : 'Exact match',
  };
}

// Both operators concatenate their features' boundaries into flat tensors.
// Preserve the stored order and full precision when testing an endpoint.
export function intervalGroups(model: OMLEModel, node: Node, slots: SourceSlot[]) {
  const buckets = node.op === 'Bucketizer';
  const numbers = (key: string) => attributeValues(model, node, key).map(Number);
  const offsets = numbers(buckets ? 'boundary_offsets' : 'bin_offsets');
  const left = numbers(buckets ? 'boundaries' : 'bin_left');
  const right = numbers('bin_right');
  const lc = numbers('left_closed');
  const rc = numbers('right_closed');
  const values = numbers('bin_values');
  if (offsets.length < 2 || offsets[0] !== 0 || offsets[offsets.length - 1] !== left.length ||
      offsets.some((v, i) => !Number.isSafeInteger(v) || v < offsets[i - 1])) return [];
  if (!buckets && [right, lc, rc, values].some(a => a.length !== left.length)) return [];
  const fallback = scalar(node, 'default_value') ?? NaN;
  const missingValue = scalar(node, 'map_missing_to') ?? NaN;
  const bound = (v: number) => v === Infinity ? '+∞' : v === -Infinity ? '−∞' : String(v);
  const groups = [];
  for (let index = 0; index < offsets.length - 1; index++) {
    const start = offsets[index], end = offsets[index + 1];
    const input = slots[index]?.value;
    const x = Number(input);
    const bins = [];
    let match: number | undefined;
    // K bucket boundaries define K + 1 intervals, including both tails.
    const stop = buckets ? end + 1 : end;
    for (let i = start; i < stop; i++) {
      const lo = buckets ? (i === start ? -Infinity : left[i - 1]) : left[i];
      const hi = buckets ? (i === end ? Infinity : left[i]) : right[i];
      if (Number.isNaN(lo) || Number.isNaN(hi) || lo > hi) return [];
      const closedLeft = buckets ? i > start : !!lc[i];
      const closedRight = !buckets && !!rc[i];
      const interval = (closedLeft ? '[' : '(') + bound(lo) + ', ' + bound(hi) + (closedRight ? ']' : ')');
      const above = (buckets && i === start) || (closedLeft ? x >= lo : x > lo);
      const below = (buckets && i === end) || (closedRight ? x <= hi : x < hi);
      if (input !== undefined && !missing(input) && above && below && match === undefined) match = i - start;
      bins.push({ interval, value: buckets ? i - start : values[i] });
    }
    const name = slots[index]?.name ?? node.outputs?.[0]?.field_names?.[index] ?? 'Feature ' + index;
    const rule = input === undefined ? undefined : missing(input) ? 'Missing input'
      : match === undefined ? 'No matching interval' : bins[match].interval;
    groups.push({ index, name, input, bins, match, rule, fallback, missingValue });
  }
  return groups;
}

type Factor = { index: number; power: number };
type Term = { index: number; factors: Factor[]; degree: number; label?: string };

// The powers matrix overrides degree settings. Store just the nonzero
// factors so large, sparse interaction matrices remain cheap to display.
export function polynomialTerms(model: OMLEModel, node: Node, width: number) {
  const terms: Term[] = [];
  const labels = node.outputs?.[0]?.field_names;
  const add = (factors: Factor[]) => {
    const index = terms.length;
    terms.push({ index, factors, degree: factors.reduce((s, f) => s + f.power, 0), label: labels?.[index] });
  };
  const attr = node.attributes?.find(a => a.name === 'powers');
  if (attr) {
    const tensor = tvTensor(attr, model);
    if (!tensor) return;
    const { shape, data } = tensorToData(tensor);
    const [count, cols] = shape;
    if (shape.length !== 2 || !count || !cols || count * cols !== data.length) return;
    for (let i = 0; i < count; i++) {
      const factors: Factor[] = [];
      for (let index = 0; index < cols; index++) {
        const power = Number(data[i * cols + index]);
        if (!Number.isSafeInteger(power) || power < 0) return;
        if (power) factors.push({ index, power });
      }
      add(factors);
    }
    return { terms, width: cols, limited: false };
  }

  // Generate sorted combinations in OMLE order, limiting work on large
  // implicit expansions even when the graph supplies no output shape.
  const min = Math.max(1, Number(scalar(node, 'min_degree') ?? 0));
  const max = Number(scalar(node, 'max_degree'));
  const distinct = !!scalar(node, 'interaction_only');
  if (!width || !Number.isSafeInteger(min) || !Number.isSafeInteger(max) || max < 0) return;
  if (scalar(node, 'include_bias') !== 0) add([]);
  const factors: Factor[] = [];
  const limit = 10000;
  function generate(first: number, remaining: number) {
    if (!remaining) {
      add(factors.map(f => ({ ...f })));
      return;
    }
    const end = distinct ? width - remaining + 1 : width;
    for (let i = first; i < end && terms.length <= limit; i++) {
      const last = factors[factors.length - 1];
      if (last?.index === i) last.power++;
      else factors.push({ index: i, power: 1 });
      generate(distinct ? i + 1 : i, remaining - 1);
      if (last?.index === i) last.power--;
      else factors.pop();
    }
  }
  const end = distinct ? Math.min(width, max) : max;
  for (let d = min; d <= Math.min(end, 64) && terms.length <= limit; d++) generate(0, d);
  return { terms: terms.slice(0, limit), width, limited: terms.length > limit || end > 64 };
}

export function projectionMatrix(model: OMLEModel, node: Node) {
  const source = node.linear?.coefficients ?? node.attributes?.find(a => a.name === 'components');
  const tensor = tvTensor(source, model);
  if (!tensor) return;
  const { data, shape } = tensorToData(tensor);
  const width = shape[shape.length - 1];
  const count = shape.length === 1 ? 1 : shape[0];
  if (!count || !width || shape.length > 2 || data.length !== count * width) return;
  const bias = tvTensor(node.linear?.intercept, model);
  const intercepts = bias ? tensorToData(bias).data : [];
  const centered = node.op === 'PCA' || node.op === 'SparsePCA';
  const means = centered ? attributeValues(model, node, 'mean') : [];
  if (node.linear?.intercept && intercepts.length !== count) return;
  if (centered && node.attributes?.some(a => a.name === 'mean') && means.length !== width) return;
  const labels = node.outputs?.[0]?.field_names;
  const components = Array.from({ length: count }, (_, i) => labels?.[i] ?? 'Component ' + (i + 1));
  return { width, components, data, means, intercepts };
}

export function projectionRows(matrix: NonNullable<ReturnType<typeof projectionMatrix>>, slots: SourceSlot[], component: number) {
  const { width, data, means } = matrix;
  return Array.from({ length: width }, (_, index) => {
    const input = slots[index]?.value;
    const weight = Number(data[component * width + index]);
    const mean = means[index];
    const contribution = typeof input === 'number' ? (input - Number(mean ?? 0)) * weight : undefined;
    return { index, name: slots[index]?.name ?? 'Feature ' + index, weight, input, mean, contribution };
  });
}
