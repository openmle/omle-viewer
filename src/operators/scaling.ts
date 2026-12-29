import { Engine } from '@openmle/omle';
import { display } from '../calculation.ts';
import { parameters, partial, unavailable, type Context, type Report } from './report.ts';

export function normalizer(ctx: Context): Report {
  const { slots, step } = ctx;
  const { number, text, output } = parameters(ctx);
  const norm = text('norm', 'l2');
  const p = number('p', norm === 'max' ? Infinity : norm === 'l1' ? 1 : 2);
  const threshold = number('zero_threshold', 0);
  const terms = slots.map(s => typeof s.value === 'number' ? Math.abs(s.value) ** (p === Infinity ? 1 : p) : undefined);
  const total = terms.reduce<number>((v, t) => p === Infinity ? Math.max(v, t ?? 0) : v + (t ?? 0), 0);
  const length = terms.includes(undefined) ? undefined : p === Infinity ? total : total ** (1 / p);
  const keep = length !== undefined && (length === 0 || length < threshold);
  const rule = p === Infinity ? 'max |x|' : p === 1 ? 'Σ |x|' : '(Σ |x|^' + p + ')^(1/' + p + ')';
  return {
    rule: 'Divide each feature by ' + rule,
    settings: 'Keep zero norms or norms below ' + threshold,
    panel: () => ({
      detail: step ? length === undefined ? partial.formula : 'Calculated norm ' + display(length) + (keep ? ' · Row unchanged' : '') : undefined,
      headings: ['#', 'Feature', ...(step ? ['Input', p === Infinity ? '|x|' : '|x|^' + p, 'Output'] : [])],
      metric: step ? 'Contribution' : undefined,
      items: slots.map((s, i) => ({
        cells: [i, s.name, ...(step ? [s.value, terms[i], output(i)] : [])],
        bar: terms[i], active: p === Infinity && terms[i] !== undefined && terms[i] === length
      })),
    }),
    explain: i => length === undefined ? partial : {
      feature: slots[i]?.name,
      formula: keep ? 'Keep input · norm ' + display(length) : display(slots[i]?.value) + ' / ' + display(length),
      terms: [rule + ' = ' + display(length), ...terms.map((v, j) => slots[j].name + ' · ' + display(v))]
    },
  };
}

export function power(ctx: Context): Report {
  const { numbers, text, flag, input, output, name } = parameters(ctx);
  const lambdas = numbers('lambdas'), means = numbers('mean'), scales = numbers('scale');
  if (!lambdas.length) return unavailable('Missing power parameters.');
  const box = text('method', 'yeo_johnson') === 'box_cox';
  const standard = flag('standardize', true) && means.length && scales.length;
  function transform(x: number, i: number) {
    const sign = !box && x < 0 ? -1 : 1;
    const base = box ? x : 1 + Math.abs(x);
    const exponent = sign < 0 ? 2 - lambdas[i] : lambdas[i];
    const logarithm = Math.abs(exponent) < 1e-10;
    const raw = sign * (logarithm ? Math.log(base) : (base ** exponent - 1) / exponent);
    const result = standard ? (raw - (means[i] ?? 0)) / (scales[i] ?? 1) : raw;
    const formula = (sign < 0 ? '−' : '') + (logarithm ? 'ln(' + display(base) + ')' :
      '(' + display(base) + '^' + display(exponent) + ' − 1) / ' + display(exponent));
    return { raw, result, formula };
  }
  return {
    rule: (box ? 'Box–Cox' : 'Yeo–Johnson') + (standard ? ' → (power − mean) / scale' : ''),
    selector: { label: 'Feature', choices: lambdas.map((_, i) => name(i)) },
    panel: i => {
      const v = input(i);
      const current = typeof v === 'number' && Number.isFinite(v) ? v : undefined;
      const low = box ? Math.min(0.05, current && current > 0 ? current : 1) : Math.min(-3, current ?? 0);
      const high = Math.max(3, current ?? 0);
      const x = Array.from({ length: 121 }, (_, j) => low + (high - low) * j / 120);
      return {
        detail: 'λ = ' + display(lambdas[i]) + (ctx.step ? ' · Input ' + display(v) + ' → Output ' + display(output(i)) : ''),
        plot: { x, marker: current, series: [{ name: 'Transformed value', values: x.map(v => transform(v, i).result) }] },
        headings: ['Feature', 'λ', ...(standard ? ['Mean', 'Scale'] : []), ...(ctx.step ? ['Input', 'Power', 'Output'] : [])],
        items: lambdas.map((lambda, j) => ({
          active: j === i, cells: [name(j), lambda, ...(standard ? [means[j], scales[j]] : []),
          ...(ctx.step ? [input(j), input(j) === undefined ? undefined : transform(Number(input(j)), j).raw, output(j)] : [])]
        })),
      };
    },
    explain: i => {
      if (input(i) === undefined || i >= lambdas.length) return partial;
      const { raw, formula } = transform(Number(input(i)), i);
      return {
        feature: name(i), formula: standard ? '(' + display(raw) + ' − ' + display(means[i]) + ') / ' + display(scales[i]) : formula,
        terms: standard ? [formula + ' ≈ ' + display(raw)] : undefined
      };
    },
  };
}

export function continuous(ctx: Context): Report {
  const { numbers, number, text, input, output, name } = parameters(ctx);
  const orig = numbers('orig_points'), norm = numbers('norm_points'), offsets = numbers('point_offsets');
  if (!offsets.length) offsets.push(0, orig.length);
  if (!orig.length || norm.length !== orig.length || offsets.length < 2 || offsets[0] !== 0 ||
    offsets[offsets.length - 1] !== orig.length || offsets.some((v, i) => !Number.isInteger(v) || v < offsets[i - 1])) {
    return unavailable('Missing or inconsistent breakpoints.');
  }
  const treatment = text('outlier_treatment', 'as_is');
  const missing = 'Missing → ' + display(number('map_missing_to', NaN));
  function locate(i: number) {
    const x = Number(input(i)), start = offsets[i], last = offsets[i + 1] - 1;
    if (input(i) === undefined) return partial;
    if (Number.isNaN(x)) return { formula: missing };
    if (last < start) return { formula: 'Keep input' };
    if (last === start) return { formula: 'Constant ' + norm[start], lo: start, hi: start };
    if (x < orig[start] || x > orig[last]) {
      if (treatment === 'as_missing_values') return { formula: missing };
      if (treatment === 'as_extreme_values') {
        const j = x < orig[start] ? start : last;
        return { formula: 'Clamp to ' + orig[j] + ' → ' + norm[j], lo: j, hi: j };
      }
    }
    let hi = start + 1;
    while (hi < last && orig[hi] < x) hi++;
    const lo = hi - 1;
    return {
      lo, hi, formula: display(norm[lo]) + ' + (' + display(x) + ' − ' + display(orig[lo]) + ') / ' +
        display(orig[hi] - orig[lo]) + ' × ' + display(norm[hi] - norm[lo])
    };
  }
  return {
    rule: 'Linear interpolation between fitted points',
    settings: 'Outliers · ' + treatment + ' · ' + missing,
    selector: { label: 'Feature', choices: offsets.slice(1).map((_, i) => name(i)) },
    panel: i => {
      const start = offsets[i], end = offsets[i + 1], hit = locate(i);
      const x = orig.slice(start, end);
      return {
        detail: ctx.step ? hit.formula + ' → ' + display(output(i)) : undefined,
        plot: { x, marker: Number(input(i)), knots: x, series: [{ name: 'Mapped value', values: norm.slice(start, end) }] },
        headings: ['Point', 'Input', 'Mapped value'],
        items: x.map((v, j) => ({ cells: [j, v, norm[start + j]], active: 'lo' in hit && (hit.lo === start + j || hit.hi === start + j) }))
      };
    },
    explain: i => ({ feature: name(i), formula: locate(i).formula }),
  };
}

export function splines(ctx: Context): Report {
  const { number, text, flag, matrix, name, input, output } = parameters(ctx);
  const knots = matrix('knots'), degree = number('degree', 3), mode = text('extrapolation', 'constant');
  if (!knots || !Number.isInteger(degree) || degree < 0 || knots.rows < 2 * degree + 2) return unavailable('Invalid spline knots or degree.');
  const width = knots.rows - degree - 1 - (mode === 'periodic' ? degree : 0) - Number(!flag('include_bias', true));
  if (width < 1) return unavailable('No spline columns.');
  return {
    rule: 'Degree ' + degree + ' · ' + width + ' basis functions per feature',
    settings: 'Extrapolation · ' + mode + ' · Bias ' + (flag('include_bias', true) ? 'included' : 'dropped'),
    selector: { label: 'Feature', choices: Array.from({ length: knots.cols }, (_, i) => name(i)) },
    panel: i => {
      const t = Array.from({ length: knots.rows }, (_, j) => knots.data[j * knots.cols + i]);
      const low = t[degree], high = t[t.length - degree - 1];
      const x = Array.from({ length: 121 }, (_, j) => low + (high - low) * j / 120);
      // Evaluate one fitted column with the same runtime as the pipeline.
      let plot;
      if (width <= 512 && degree <= 32 && high > low) {
        const engine = new Engine({
          inputs: [{ name: 'x' }], outputs: [{ name: 'y' }], nodes: [{
            name: 'curve', op: 'SplineTransformer', domain: 'omle.feature', inputs: [{ name: { value: 'x' } }], outputs: [{ name: 'y' }],
            attributes: [{ name: 'knots', tensor: { type: { dtype: 'FLOAT64', shape: [t.length, 1] }, float64_data: t } },
            { name: 'degree', i: degree }, { name: 'include_bias', b: flag('include_bias', true) }, { name: 'extrapolation', s: mode }],
          }]
        });
        try {
          const result = engine.run({ x: { dtype: 'FLOAT64', data: x, shape: [x.length, 1] } }).y.data;
          plot = {
            x, marker: Number(input(i)), knots: t, series: Array.from({ length: Math.min(32, width) }, (_, k) =>
              ({ name: 'Basis ' + k, values: x.map((_, j) => Number(result[j * width + k])) }))
          };
        } catch { /* The knot table remains available for malformed parameters. */ }
      }
      return {
        plot, detail: (plot ? width > 32 ? 'First 32 curves · ' : '' : 'Curve preview unavailable · ') +
          'Knots ' + t.slice(0, 18).map(display).join(', ') + (t.length > 18 ? ' …' : '') +
          (ctx.step ? ' · Input ' + display(input(i)) : ''),
        headings: ['Basis', 'Output slot', 'Start knot', 'End knot', ...(ctx.step ? ['Output'] : [])],
        items: Array.from({ length: width }, (_, k) => {
          const idx = i * width + k, v = output(idx);
          return { cells: [k, idx, t[k], t[k + degree + 1], ...(ctx.step ? [v] : [])], active: !!v, bar: v === undefined ? undefined : Number(v) };
        }), metric: ctx.step ? 'Activation' : undefined,
      };
    },
    explain: i => {
      const f = Math.floor(i / width);
      return input(f) === undefined ? partial : {
        feature: name(f), formula: 'Degree ' + degree + ' · B' + i % width +
          '(' + display(input(f)) + ') · ' + mode + ' extrapolation'
      };
    },
  };
}
