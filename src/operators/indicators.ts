import { display } from '../calculation.ts';
import type { Cell } from '../transformations.ts';
import { parameters, partial, unavailable, type Context, type Report } from './report.ts';

const missing = (v: Cell) => v === null || Number.isNaN(v);

export function indicators(ctx: Context): Report {
  const { node, slots, step } = ctx;
  const { list, number, numbers, attr, text, flag, name, input, output } = parameters(ctx);
  if (node.op === 'MissingIndicator') {
    const all = text('features_mode', 'missing_only') === 'all' || !attr('feature_indices');
    const indices = all ? slots.map(s => s.index) : numbers('feature_indices');
    const mapped = new Map(indices.map((j, i) => [j, i]));
    const strict = !all && flag('error_on_new', true);
    const source = (j: number) => name(j) + ' [' + j + ']';
    const width = indices.reduce((n, i) => Math.max(n, i + 1), slots.length);
    if (!Number.isSafeInteger(width) || width > 1000000) return unavailable('Invalid feature indices.');
    return {
      rule: 'Missing → 1 · Present → 0',
      settings: all ? 'All columns' : strict ? 'New missing values raise an error' : 'Fitted columns only',
      panel: () => ({
        headings: ['Input', 'Indicator slot', ...(step ? ['Value', 'State', 'Output'] : [])],
        items: Array.from({ length: width }, (_, j) => {
          const i = mapped.get(j), value = input(j);
          return {
            cells: [source(j), i ?? 'Excluded', ...(step ? [value, value === undefined ? '—' :
              missing(value) ? 'Missing' : 'Present', i === undefined ? undefined : output(i)] : [])], active: missing(value)
          };
        }),
      }),
      explain: i => input(indices[i]) === undefined ? partial : {
        feature: source(indices[i]),
        formula: display(input(indices[i])) + (missing(input(indices[i])) ? ' is missing' : ' is present')
      },
    };
  }
  const classes = list('classes');
  if (!classes.length) return unavailable('Class labels unavailable.');
  const multi = node.op === 'MultiLabelBinarizer';
  const binary = !multi && classes.length === 2;
  const neg = multi ? 0 : number('neg_label', 0), pos = multi ? 1 : number('pos_label', 1);
  const matches = new Set<number>();
  if (multi) {
    const byLabel = new Map(classes.map((v, i) => [String(v), i]));
    for (const { value } of slots) {
      if (value === undefined || value === '' || missing(value)) continue;
      const hit = byLabel.get(String(value));
      if (hit !== undefined) matches.add(hit);
    }
  } else if (input(0) != null) {
    matches.add(classes.findIndex(v => typeof v === 'string' ? v === String(input(0)) : v === Number(input(0))));
  }
  const incomplete = slots.some(s => s.value === undefined);
  return {
    rule: binary ? 'Second class → ' + pos + ' · Other → ' + neg : 'Match → ' + pos + ' · Other → ' + neg,
    settings: classes.length + ' classes',
    panel: () => ({
      detail: step ? 'Input · ' + slots.filter(s => s.value !== '' && s.value !== undefined).map(s => display(s.value)).join(', ') : undefined,
      headings: ['Class', 'Output slot', 'Encoded value', ...(step ? ['Recorded'] : [])],
      items: classes.map((v, j) => ({
        cells: [v, binary ? 0 : j, binary && j === 0 ? neg : pos,
          ...(step ? [output(binary ? 0 : j)] : [])], active: matches.has(j)
      })),
    }),
    explain: i => {
      const j = binary ? 1 : i;
      if (incomplete && !matches.has(j)) return partial;
      return { feature: 'Class ' + display(classes[j]), formula: matches.has(j) ? 'Match → ' + pos : 'No match → ' + neg };
    },
  };
}

export function imputation(ctx: Context): Report {
  const { matrix, number, text, flag, input, name, output } = parameters(ctx);
  const train = matrix('train_features');
  if (!train) return unavailable('Training features unavailable.');
  const { data, cols, rows } = train;
  const k = number('n_neighbors', 5), weighted = text('weights', 'uniform') === 'distance';
  const expanded = text('distance_formula', 'direct') === 'expanded';
  const complete = ctx.slots.length === cols && ctx.slots.every(s => typeof s.value === 'number' || s.value === null);
  const value = (r: number, i: number) => data[r * cols + i];
  // Match the engine's two evaluation orders for nan_euclidean distances.
  function distance(r: number) {
    let count = 0, sum = 0, xx = 0, yy = 0, dot = 0, xm = 0, ym = 0;
    for (let j = 0; j < cols; j++) {
      const x = Number(input(j) ?? NaN), y = value(r, j);
      const a = Number.isNaN(x), b = Number.isNaN(y);
      if (!a && !b) { count++; sum += (x - y) ** 2; dot += x * y; }
      if (!a) { xx += x * x; if (b) xm += x * x; }
      if (!b) { yy += y * y; if (a) ym += y * y; }
    }
    if (!count) return NaN;
    return expanded ? Math.sqrt(Math.max(0, Math.max(0, -2 * dot + xx + yy) - xm - ym) / count * cols)
      : Math.sqrt(sum * cols / count);
  }
  const distances = Array.from({ length: rows }, (_, r) => ({ r, d: complete ? distance(r) : NaN }));
  if (complete) distances.sort((a, b) => (Number.isNaN(a.d) ? Infinity : a.d) - (Number.isNaN(b.d) ? Infinity : b.d));
  function donors(i: number) {
    const eligible = distances.filter(p => !Number.isNaN(value(p.r, i)));
    const nearest = eligible.slice(0, k).filter(p => !Number.isNaN(p.d));
    const zero = nearest.some(p => p.d === 0);
    const weights = new Map(nearest.map(({ r, d }) => [r, !weighted ? 1 : zero ? Number(d === 0) : 1 / d]));
    const total = [...weights.values()].reduce((a, b) => a + b, 0);
    const formula = !eligible.length ? (flag('keep_empty_features') ? 'Empty column → 0' : 'Empty column · missing') :
      !nearest.length ? 'No shared features → training column mean' :
        'Sum of ' + nearest.length + ' weighted values / ' + display(total);
    return { eligible, weights, formula };
  }
  return {
    rule: 'Nearest donors · ' + k + ' neighbors · ' + (weighted ? 'inverse distance' : 'uniform weights'),
    settings: rows + ' training rows · ' + cols + ' features',
    selector: {
      label: 'Feature', choices: Array.from({ length: cols }, (_, i) => name(i)),
      initial: Math.max(0, ctx.slots.slice(0, cols).findIndex(s => missing(s.value)))
    },
    panel: i => {
      const { eligible, weights, formula } = donors(i);
      const use = complete && missing(input(i));
      return {
        detail: ctx.step ? (!complete ? partial.formula : use ? formula : 'Keep observed value') + ' → ' + display(output(i)) :
          'Training rows with an observed value for this feature',
        metric: use ? 'Weight' : undefined, headings: ['Training row', name(i), ...(complete ? ['Distance'] : []), ...(use ? ['Weight'] : [])],
        items: eligible.map(({ r, d }) => ({
          cells: [r, value(r, i), ...(complete ? [d] : []), ...(use ? [weights.get(r)] : [])],
          active: use && weights.has(r), bar: weights.get(r)
        })), empty: 'No eligible training rows.'
      };
    },
    explain: i => {
      if (input(i) === undefined || i >= cols) return partial;
      if (!missing(input(i))) return { feature: name(i), formula: 'Keep ' + display(input(i)) };
      if (!complete) return partial;
      const { weights, formula } = donors(i);
      return { feature: name(i), formula, terms: [...weights].map(([r, w]) => 'Row ' + r + ' · ' + display(value(r, i)) + ' × ' + display(w)) };
    },
  };
}
