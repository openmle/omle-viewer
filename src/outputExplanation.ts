import { exprTree } from '@openmle/omle';
import type { Node, OMLEModel, SerializedTensor, StepSnapshot } from '@openmle/omle';
import { capturedBaskets, matchRules, readRules } from './associationRules.ts';
import { formatExpr } from './components/shared/formatExpr.ts';
import { conversionRows, intervalGroups, lookupRows, polynomialTerms, projectionMatrix, projectionRows } from './featureTransforms.ts';
import { viewerKind, isTransformation } from './modelViewer.ts';
import { attributeValues, categoryIndex, cell, encoderGroups, inputLayout, mapSlots, refCell, scalerRows,
  type SourceSlot } from './transformations.ts';
import { display, type Formula, type OutputCalculation } from './calculation.ts';
import { modelCalculations } from './modelExplanation.ts';
import { quantilePosition, quantileTable } from './quantiles.ts';
import { idfWeights, tokenCounts } from './textTransforms.ts';
import { operatorReport } from './operators/index.ts';

const unavailable = { formula: 'Input unavailable in this trace' };

function transformation(model: OMLEModel, node: Node, step: StepSnapshot, row: number,
  slots: SourceSlot[], kind: string): Formula {
  const output = step.outputs[node.outputs?.[0]?.name ?? ''];
  const attr = (name: string) => node.attributes?.find(a => a.name === name);
  switch (kind) {
    case 'QuantileTransformer': {
      const table = quantileTable(model, node);
      return i => {
        const curve = table?.feature(i);
        if (!curve) return;
        const input = slots[i]?.value;
        if (input === undefined) return unavailable;
        const position = quantilePosition(curve, input);
        return { feature: slots[i].name, formula: position
          ? display(input) + ' · ' + position.formula : 'Missing input' };
      };
    }
    case 'CountVectorizer': {
      const { binary, complete, counts, terms } = tokenCounts(model, node, slots);
      return i => {
        const count = counts.get(i) ?? 0;
        const formula = !complete ? 'Partial input · ' + count + ' seen'
          : binary ? count + ' > 0 ? 1 : 0' : count + (count === 1 ? ' occurrence' : ' occurrences');
        return terms[i] === undefined ? undefined : { feature: terms[i], formula };
      };
    }
    case 'TfIdfTransformer': {
      const { term, weights } = idfWeights(model, node, slots);
      return i => {
        const input = slots[i]?.value;
        if (input === undefined) return unavailable;
        if (weights[i] === undefined) return;
        return { feature: term(i), formula: display(input) + ' × ' + display(weights[i]) };
      };
    }
    case 'Derive': {
      const a = attr('expr');
      const expr = a && exprTree(a);
      const first = node.inputs?.[0]?.name?.value;
      return i => {
        if (!expr) return;
        const formula = formatExpr(expr, (name, field) => display(field
          ? refCell(model, step, { value: name, field }, row)
          : cell(step.inputs[name], row, name === first ? i : 0)));
        return { feature: formatExpr(expr), formula };
      };
    }
    case 'Concat':
    case 'TakeSlots': {
      const { outputs } = mapSlots(node, slots);
      return i => {
        const s = outputs[i]?.source;
        if (!s || s.value === undefined) return unavailable;
        return { feature: s.name, formula: 'Copy ' + s.source + '[' + s.column + '] (' + display(s.value) + ')' };
      };
    }
    case 'StandardScaler':
    case 'MinMaxScaler':
    case 'RobustScaler':
    case 'MaxAbsScaler': {
      const { rows, centered, scaled, range } = scalerRows(model, node, slots);
      if (range && !(centered && scaled)) return () => undefined;
      return i => {
        const f = rows[i];
        if (f?.input === undefined) return unavailable;
        const x = display(f.input);
        const centeredX = centered ? '(' + x + ' − ' + display(f.center) + ')' : x;
        const normalized = scaled ? centeredX + ' / ' + display(f.scale) : centeredX;
        const formula = !range ? normalized : f.scale === 0 ? 'Zero data range → ' + display(range.min)
          : normalized + ' × ' + display(range.max - range.min) + (range.min < 0 ? ' − ' : ' + ') + display(Math.abs(range.min));
        return { feature: f.name, formula };
      };
    }
    case 'Imputer': {
      const fields = conversionRows(model, node, slots, output, row);
      return i => {
        const f = fields[i];
        if (f?.input === undefined) return unavailable;
        const formula = f.missing ? 'Replace ' + display(f.input) + ' with ' + display(f.fill) : 'Keep ' + display(f.input);
        return { feature: f.name, formula };
      };
    }
    case 'MapValues':
      return i => {
        const s = slots[i];
        if (s?.value === undefined) return unavailable;
        const lookup = lookupRows(model, node, s.value);
        if (!lookup) return;
        return { feature: s.name, formula: display(s.value) + ' · ' + lookup.rule };
      };
    case 'OneHotEncoder':
    case 'TargetEncoder':
    case 'LabelEncoder':
    case 'OrdinalEncoder': {
      const groups = encoderGroups(model, node, slots);
      const matches = groups.map(g => categoryIndex(g.entries, g.input));
      return i => {
        const g = groups.find(g => i >= g.base && i < g.base + g.count);
        if (!g || g.input === undefined) return unavailable;
        const match = matches[g.index];
        const x = display(g.input);
        const feature = g.name;
        if (kind !== 'OneHotEncoder') {
          const c = i - g.base;
          if (match < 0 && !g.fallback.length) return { feature, formula: x + ' · Unknown category → NaN' };
          const mapping = match < 0 ? 'Default' : 'Category index ' + match;
          const v = match < 0 ? g.fallback[c] : g.entries[match].encoded[c];
          return { feature, formula: x + ' · ' + mapping + (v === undefined ? ' unavailable' :
            kind === 'TargetEncoder' || g.count > 1 ? ' · Value ' + display(v) : '') };
        }
        const key = g.entries[i - g.base].category;
        const dropped = match >= 0 && g.entries[match].position === undefined;
        return { feature, formula: x + (match === i - g.base ? ' matches ' : ' differs from ') + display(key) +
          (dropped ? ' · Dropped category' : '') };
      };
    }
    case 'PolynomialFeatures': {
      const expansion = polynomialTerms(model, node, slots.length);
      return i => {
        const term = expansion?.terms[i];
        if (!term) return;
        const product = (value: boolean) => term.factors.map(({ index, power }) => {
          const slot = slots[index];
          const factor = value ? display(slot?.value) : slot?.name ?? 'x' + index;
          return power > 1 ? '(' + factor + ')^' + power : factor;
        }).join(' × ');
        return { feature: product(false) || 'Bias', formula: product(true) || '1' };
      };
    }
    case 'projection':
    case 'PCA':
    case 'SparsePCA':
    case 'TruncatedSVD': {
      const matrix = projectionMatrix(model, node);
      return i => {
        if (!matrix || i >= matrix.components.length) return;
        const fields = projectionRows(matrix, slots, i);
        const terms = fields.map(f => {
          const x = f.mean === undefined ? display(f.input) : '(' + display(f.input) + ' − ' + display(f.mean) + ')';
          return f.name + ' · ' + x + ' × ' + display(f.weight) + ' ≈ ' + display(f.contribution);
        });
        const bias = matrix.intercepts[i];
        return { feature: matrix.components[i], terms,
          formula: 'Sum of ' + fields.length + ' products' + (bias === undefined ? '' : ' + ' + display(bias)) };
      };
    }
    case 'Bucketizer':
    case 'Discretizer': {
      const groups = intervalGroups(model, node, slots);
      return i => {
        const g = groups[i];
        if (!g) return;
        if (!g.rule) return unavailable;
        const formula = g.match === undefined ? g.rule : String(g.input) + ' ∈ ' + g.rule;
        return { feature: g.name, formula };
      };
    }
    case 'NormDiscrete': {
      const target = attr('value');
      const value = target?.s ?? target?.i ?? target?.f64 ?? target?.f32 ?? target?.b;
      return i => {
        const v = slots[i]?.value;
        if (v === undefined) return unavailable;
        return { feature: slots[i].name, formula: v === null || Number.isNaN(v)
          ? 'Missing value mapping' : display(v) + ' = ' + display(value) + ' ? 1 : 0' };
      };
    }
    case 'Binarizer': {
      const name = attr('thresholds') ? 'thresholds' : 'threshold';
      const thresholds = attributeValues(model, node, name);
      return i => ({ feature: slots[i]?.name,
        formula: display(slots[i]?.value) + ' > ' + display(thresholds[i] ?? thresholds[0] ?? attr(name)?.f64 ?? attr(name)?.f32 ?? 0) + ' ? 1 : 0' });
    }
    default: return operatorReport({ model, node, slots, step, row }).explain;
  }
}

function association(node: Node, step: StepSnapshot, row: number): Formula {
  const basket = capturedBaskets(Object.values(step.inputs)[0])[row];
  const data = readRules(node);
  if (!basket || !('rules' in data)) return () => unavailable;
  const matches = matchRules(data.rules, basket);
  const sources = new Map<string, number>();
  for (const [index, added] of matches) for (const item of added) sources.set(item, index);
  return (i, name) => {
    const item = cell(step.outputs[name], row, i);
    const source = typeof item === 'string' ? sources.get(item) : undefined;
    if (source === undefined) return { formula: item === '' ? 'Unused suggestion slot' : 'No matching rule captured' };
    return { feature: 'Rule #' + (source + 1), formula: 'Basket contains ' + data.rules[source].antecedent.map(display).join(' + ') };
  };
}

function capturedColumns(t: SerializedTensor, row: number) {
  const width = t.shape.slice(1).reduce((a, b) => a * b, 1);
  const count = Math.max(0, Math.min(width, (t.data?.length ?? 0) - row * width));
  return { width, count };
}

// The result side of every line comes from the snapshot. Formulas only
// describe its provenance, including when the input trace was truncated.
export function explainOutputs(model: OMLEModel, node: Node, step: StepSnapshot, row: number) {
  const kind = viewerKind(node);
  const { slots, inputGroups } = inputLayout(model, node, step, row);
  let explain: Formula;
  if (kind === 'Cast' || ((!node.domain || node.domain === 'omle.core') &&
      ['Identity', 'SparseToDense', 'DenseToSparse'].includes(node.op ?? ''))) {
    // These operators pair each output with the corresponding input, in declaration order.
    const outputs = node.outputs ?? [];
    explain = (column, name) => {
      const index = outputs.findIndex(out => out.name === name);
      const group = inputGroups[index];
      if (!group || column >= group.count) return unavailable;
      const slot = slots[group.start + column];
      if (slot.value === undefined) return unavailable;
      return { feature: outputs[index].field_names?.[column] ?? slot.name, formula: kind === 'Cast'
        ? step.outputs[name].dtype + '(' + display(slot.value) + ')'
        : 'Copy ' + slot.source + '[' + slot.column + '] (' + display(slot.value) + ')' };
    };
  } else if (kind && isTransformation(kind)) explain = transformation(model, node, step, row, slots, kind);
  else if (kind === 'association_rules') explain = association(node, step, row);
  else if (node.composite) {
    explain = (column, name) => {
      const source = node.composite?.output_aliases?.find(a => a.to_name === name)?.from_name ?? name;
      const child = step.children?.find(s => Object.prototype.hasOwnProperty.call(s.outputs, source));
      const value = child && cell(child.outputs[source], row, column);
      return { feature: child?.nodeName, formula: 'Forward ' + source + '[' + column + ']' +
        (value === undefined ? '' : ' (' + display(value) + ')') };
    };
  } else if (node.domain === 'omle.feature' && (node.op === 'Binarizer' || node.op === 'NormDiscrete')) {
    explain = transformation(model, node, step, row, slots, node.op);
  } else explain = modelCalculations(model, node, step, row, slots);

  const lines: OutputCalculation[] = [];
  for (const [name, tensor] of Object.entries(step.outputs)) {
    const { width, count } = capturedColumns(tensor, row);
    if (!count) {
      lines.push({ name, formula: 'Output unavailable in this trace', value: undefined });
      continue;
    }
    for (let i = 0; i < count; i++) {
      const value = cell(tensor, row, i);
      // Repeated empty tokens are padding in association rule outputs.
      if (kind === 'association_rules' && value === '' && i > 0) continue;
      const calc = explain(i, name);
      const label = width > 1 ? name + '[' + i + ']' : name;
      lines.push({ name: label, value, ...calc, formula: calc?.formula ?? 'Calculation details unavailable for ' + (node.op ?? node.name) });
    }
  }
  return lines;
}
