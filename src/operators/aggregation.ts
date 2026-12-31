import type { NameRef } from '@openmle/omle';
import { display } from '../calculation.ts';
import { expandRange } from '../components/graph/layout.ts';
import { cell, refCell, refLabel, type Cell } from '../transformations.ts';
import { parameters, partial, unavailable, type Context, type Report } from './report.ts';

export function aggregation(ctx: Context): Report {
  const { model, node, step, slots, row } = ctx;
  const { flag, numbers, number, output, attr } = parameters(ctx);
  const op = node.op;
  // A field reference reads one column of its value.
  const refs: NameRef[] = (node.inputs ?? []).flatMap(v => v.range ? expandRange(v.range).map(value => ({ value }))
    : v.name ? [v.name] : []);
  if (!refs.length) return unavailable('No input values declared.');
  const weights = op === 'MajorityVote' ? [] :
    op === 'WeightedMedian' || op === 'SoftVote' || op === 'SAMMEVote' ? attr('weights')?.float64s ?? attr('weights')?.float32s ?? [] : numbers('weights');
  const widths = new Map<string, number>();
  for (const { source } of slots) widths.set(source, (widths.get(source) ?? 0) + 1);
  const sources = refs.map((ref, i) => {
    const key = refLabel(ref);
    if (ref.field)
      return { key, width: 1, weight: weights[i] ?? 1, at: () => refCell(model, step, ref, row) };
    const tensor = step?.inputs[key];
    const width = tensor ? tensor.shape.slice(1).reduce((a, b) => a * b, 1) : widths.get(key) ?? 1;
    return { key, width, weight: weights[i] ?? 1, at: (j: number) => cell(tensor, row, j) };
  });
  const total = sources.reduce((s, a) => s + a.weight, 0);
  const sum = op === 'WeightedSum', median = op === 'WeightedMedian';
  const majority = op === 'MajorityVote' || op === 'WeightedMajorityVote';
  const samme = op === 'SAMMEVote', soft = op === 'SoftVote';
  const single = sum && sources.length === 1;
  const normalize = soft && flag('normalize_rows');
  const concat = soft && (normalize || sources.length === 1 || !sources.every(s => s.width === sources[0].width));
  const classes = numbers('classes');
  const count = samme ? classes.length || number('n_classes', 2) : concat ?
    sources.reduce((s, t) => s + t.width, 0) : sources[0].width;
  if (!Number.isSafeInteger(count) || count < 1 || count > 1000000) return unavailable('Invalid aggregation width.');
  const labels = node.outputs ?? [];
  const prediction = (id: string) => {
    const idx = labels.findIndex(o => o.name === id);
    const role = labels[idx]?.role;
    return role === 'PREDICTION' || (role !== 'PROBABILITY' && idx === (samme ? 0 : 1));
  };
  const probName = labels.find(o => !prediction(o.name))?.name;
  const winner = labels.find(o => prediction(o.name))?.name;
  const className = (j: number) => 'Class ' + (classes[j] ?? j);
  const settings = sources.length + ' inputs';
  const base = sources.map(s => ({ key: s.key, v: s.at(0), w: s.weight }));
  const fullyCaptured = base.every(s => s.v !== undefined);
  if (majority || median) {
    const votes = new Map<Cell, number>();
    if (median && fullyCaptured) base.sort((a, b) => Number(a.v) - Number(b.v));
    let acc = 0, picked = false;
    const items = base.map(({ key, v, w }) => {
      const label = op === 'MajorityVote' ? Math.round(Number(v)) : v;
      if (v !== undefined) votes.set(label, (votes.get(label) ?? 0) + w);
      acc += w;
      const first = median && fullyCaptured && !picked && acc >= total / 2;
      if (first) picked = true;
      return {
        cells: [key, w, ...(step ? [v, ...(median ? [fullyCaptured ? acc : undefined] : [])] : [])],
        bar: w, active: first || (!median && v !== undefined && label === output(0))
      };
    });
    const totals = [...votes].map(([v, w]) => display(v) + ' → ' + display(w));
    const rule = median ? 'Sort by value · first cumulative weight ≥ ' + display(total / 2) :
      'Highest vote total wins · smallest label breaks ties';
    return {
      rule, settings,
      panel: () => ({
        detail: step ? (!fullyCaptured ? partial.formula : median ? 'Median ' + display(output(0)) :
          totals.join(' · ') + ' · Winner ' + display(output(0))) : undefined,
        headings: ['Input', 'Weight', ...(step ? ['Value', ...(median ? ['Cumulative weight'] : [])] : [])], items, metric: 'Weight'
      }),
      explain: () => !fullyCaptured ? partial : {
        formula: rule, terms: median ?
          items.map(r => display(r.cells[2]) + ' · cumulative ' + display(r.cells[3])) : totals
      },
    };
  }
  const singleWeight = (i: number) => weights[i] ?? 1;
  const width = single && !step ? Math.max(count, weights.length) : count;
  const choices = Array.from({ length: width }, (_, i) => soft || samme ? className(i) : 'Column ' + i);
  const rawTotal = normalize && step && slots.every(s => s.value !== undefined)
    ? sources.reduce((sum, s) => {
      for (let j = 0; j < s.width; j++) sum += s.weight * Number(s.at(j));
      return sum;
    }, 0) : undefined;
  const divisor = (samme ? weights.reduce((s, v) => s + v, 0) : total) || 1;
  function contributions(i: number) {
    let offset = 0;
    return sources.flatMap((s, j) => {
      const column = concat ? i - offset : i;
      offset += s.width;
      if (concat && (column < 0 || column >= s.width)) return [];
      const v = samme ? base[j].v : s.at(column);
      const w = single ? singleWeight(i) : concat && !normalize ? 1 : s.weight;
      const product = v === undefined ? undefined : samme ?
        Number(v) === (classes[i] ?? i) ? w : -w / (count - 1) : Number(v) * w;
      return [{ key: s.key, v, w, product }];
    });
  }
  const rule = samme ? 'SAMME · class scores → softmax(score / ' + (count - 1) + ')' :
    normalize ? 'Join weighted scores and divide by the row sum' : concat ? 'Join probability columns' :
      sum ? single ? 'Scale each column by its weight' : 'Sum weighted inputs' : 'Weighted sum / ' + display(divisor);
  const formula = (i: number) => {
    const values = contributions(i);
    if (values.some(v => v.product === undefined)) return partial;
    const terms = values.map(v => v.key + ' · ' + display(v.v) + (samme ? ' votes ' : ' × ' + display(v.w) + ' ≈ ') + display(v.product));
    const numerator = values.reduce((sum, v) => sum + Number(v.product), 0);
    let line = display(numerator);
    if (normalize) {
      if (rawTotal === undefined) return partial;
      line = rawTotal > 0 ? line + ' / ' + display(rawTotal) : 'Uniform · 1 / ' + count;
    } else if (!sum && !concat) line += ' / ' + display(divisor);
    if (samme) line += ' · softmax over scores / ' + (count - 1);
    return { feature: choices[i], formula: line, terms };
  };
  return {
    rule, settings,
    selector: width > 1 ? {
      label: soft || samme ? 'Class' : 'Output', choices,
      outputs: step && (soft || samme) && probName ? choices.map((_, i) => output(i, probName)) : undefined
    } : undefined,
    panel: i => {
      const recorded = soft || samme ? (probName ? 'Probability ' + display(output(i, probName)) : '') +
        (winner ? ' · Prediction ' + display(output(0, winner)) : '') : 'Output ' + display(output(i));
      return {
        detail: step ? formula(i).formula + ' · ' + recorded : undefined,
        headings: ['Input', 'Weight', ...(step ? [samme ? 'Prediction' : 'Value', 'Contribution'] : [])],
        metric: step ? 'Contribution' : 'Weight',
        items: contributions(i).map(v => ({
          cells: [v.key, v.w, ...(step ? [v.v, v.product] : [])], bar: step ? v.product : v.w,
          active: samme && v.v !== undefined && Number(v.v) === (classes[i] ?? i)
        }))
      };
    },
    explain: (i, id) => (soft || samme) && prediction(id) ? {
      formula: 'Class with the largest probability',
      terms: probName ? choices.slice(0, 50).map((c, k) => c + ' · ' + display(output(k, probName))) : undefined
    } : formula(i),
  };
}
