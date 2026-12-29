import { display } from '../calculation.ts';
import { parameters, partial, unavailable, type Context, type Report } from './report.ts';

export function components(ctx: Context): Report {
  const { node, step, slots } = ctx;
  const { matrix, numbers, number, input, output, name, attr } = parameters(ctx);
  const c = matrix('components');
  if (!c) return unavailable('Component matrix unavailable.');
  const lda = node.op === 'LatentDirichletAllocation';
  const nmf = node.op === 'NMF';
  const factor = node.op === 'FactorAnalysis';
  const means = numbers('mean'), noise = numbers('noise_variance');
  const whitening = node.op === 'FastICA' ? matrix('whitening') : undefined;
  if (whitening && whitening.rows !== c.cols || node.op === 'FastICA' && attr('whitening') && !whitening) {
    return unavailable('Inconsistent whitening matrix.');
  }
  const label = lda ? 'Topic' : factor ? 'Factor' : 'Component';
  const choices = Array.from({ length: c.rows }, (_, i) => node.outputs?.[0]?.field_names?.[i] ?? label + ' ' + (i + 1));
  const width = whitening?.cols ?? c.cols;
  const complete = slots.length === width && slots.every(s => typeof s.value === 'number');
  const weight = (i: number, j: number) => c.data[i * c.cols + j];
  const centered = (j: number) => Number(input(j)) - (means[j] ?? 0);
  const prior = numbers('doc_topic_prior');
  const alpha = (i: number) => prior[i] ?? prior[0] ?? 1 / c.rows;
  const regularization = 'L1 ' + number('l1_reg', 0) + ' · L2 ' + number('l2_reg', 0);
  const rule = lda ? 'Normalize inferred topic weights across the document' :
    nmf ? 'Reconstruction = nonnegative scores × components' :
      factor && noise.length ? 'Center → adjust for noise variance → posterior factor scores' :
        whitening ? 'Center → whiten → project onto independent components' : 'Centered input × component weights';
  const settings = nmf ? regularization : lda ? 'Tolerance ' + number('mean_change_tol', 0.001) :
    width + ' features · ' + c.rows + ' ' + label.toLowerCase() + 's';
  const adjusted = factor && noise.length > 0;
  const whitened = (j: number) => {
    if (!whitening) return centered(j);
    let v = 0;
    for (let k = 0; k < width; k++) v += centered(k) * whitening.data[j * width + k];
    return v;
  };
  const values = complete && !lda && !nmf ? Array.from({ length: c.cols }, (_, j) => whitened(j)) : [];
  const selectable = whitening ? [...choices, ...Array.from({ length: whitening.rows }, (_, i) => 'Whitening axis ' + (i + 1))] : choices;
  return {
    rule, settings, selector: { label, choices: selectable, outputs: step ? choices.map((_, i) => output(i)) : undefined },
    panel: i => {
      const score = output(i);
      const detail = (lda ? 'Prior ' + display(alpha(i)) + ' · ' : '') +
        (step ? 'Recorded ' + label.toLowerCase() + ' value ' + display(score) : c.cols + (lda ? ' terms' : ' weights'));
      if (whitening && i >= c.rows) {
        const axis = i - c.rows;
        return {
          detail: 'Calculated coordinate ' + display(values[axis]), metric: 'Weight',
          headings: ['Feature', 'Mean', 'Whitening weight', ...(step ? ['Centered input', 'Product'] : [])],
          items: Array.from({ length: width }, (_, j) => {
            const w = whitening.data[axis * width + j];
            return { cells: [name(j), means[j] ?? 0, w, ...(step ? [complete ? centered(j) : undefined, complete ? centered(j) * w : undefined] : [])], bar: w };
          })
        };
      }
      if (lda || nmf) {
        const reconstruct = nmf && step && choices.every((_, k) => typeof output(k) === 'number');
        const items = Array.from({ length: c.cols }, (_, j) => {
          const w = weight(i, j);
          let sum = 0;
          if (reconstruct) for (let k = 0; k < c.rows; k++) sum += Number(output(k)) * weight(k, j);
          return {
            cells: [j, name(j), w, ...(step ? [input(j)] : []),
              ...(step && nmf ? [score === undefined ? undefined : Number(score) * w, reconstruct ? sum : undefined] : [])],
            active: lda && !!input(j), bar: w
          };
        });
        if (lda) items.sort((a, b) => b.bar - a.bar);
        return {
          detail, metric: 'Weight', items,
          headings: ['#', lda ? 'Term' : 'Feature', 'Weight', ...(step ? ['Input'] : []),
            ...(step && nmf ? ['Selected contribution', 'Full reconstruction'] : [])]
        };
      }
      return {
        detail, metric: 'Loading',
        headings: [whitening ? 'Whitened axis' : 'Feature', ...(!whitening ? ['Mean'] : []), 'Loading',
        ...(adjusted ? ['Noise variance', 'Loading / variance'] : []),
        ...(step ? [whitening ? 'Whitened input' : 'Centered input', ...(adjusted ? [] : ['Product'])] : [])],
        items: Array.from({ length: c.cols }, (_, j) => {
          const w = weight(i, j);
          return {
            cells: [whitening ? j + 1 : name(j), ...(!whitening ? [means[j] ?? 0] : []), w,
            ...(adjusted ? [noise[j], noise[j] === 0 ? 0 : w / noise[j]] : []),
            ...(step ? [values[j], ...(adjusted ? [] : [complete ? values[j] * w : undefined])] : [])], bar: w
          };
        })
      };
    },
    explain: i => {
      const feature = choices[i];
      if (lda) return { feature, formula: 'Iterative topic inference · prior ' + display(alpha(i)) + ' · γᵢ / Σγ' };
      if (nmf) return { feature, formula: 'Nonnegative least squares · ' + regularization };
      if (adjusted) return { feature, formula: 'Posterior mean · inverse(I + WΨ⁻¹Wᵀ) × WΨ⁻¹ × (x − mean)' };
      if (!complete) return partial;
      return {
        feature, formula: 'Sum of ' + c.cols + (whitening ? ' whitened' : ' centered') + ' products',
        terms: values.map((v, j) => (whitening ? 'Axis ' + (j + 1) : name(j)) + ' · ' + display(v) + ' × ' + display(weight(i, j)))
      };
    },
  };
}

export function kernelProjection(ctx: Context): Report {
  const { matrix, text, number, numbers, output, input } = parameters(ctx);
  const dual = matrix('dual_components'), fit = matrix('fit_samples');
  const kernel = text('kernel', ''), precomputed = kernel === 'precomputed';
  if (!dual || !precomputed && (!fit || fit.rows !== dual.cols)) return unavailable('Inconsistent kernel parameters.');
  const width = precomputed ? dual.cols : fit!.cols;
  const gamma = number('gamma', 1 / width), degree = number('degree', 3), offset = number('coef0', 0);
  const colMeans = numbers('kernel_center_row_mean'), overall = numbers('kernel_center_all_mean')[0] ?? 0;
  const complete = ctx.slots.length === width && ctx.slots.every(s => typeof s.value === 'number');
  function similarity(j: number) {
    if (precomputed) return Number(input(j));
    let dot = 0, xx = 0, yy = 0, dist = 0;
    for (let f = 0; f < width; f++) {
      const x = Number(input(f)), y = fit!.data[j * width + f];
      dot += x * y; xx += x * x; yy += y * y; dist += (x - y) ** 2;
    }
    switch (kernel) {
      case 'linear': return dot;
      case 'rbf': return Math.exp(-gamma * dist);
      case 'polynomial': case 'poly': return (gamma * dot + offset) ** degree;
      case 'sigmoid': return Math.tanh(gamma * dot + offset);
      case 'cosine': return xx && yy ? dot / (Math.sqrt(xx) * Math.sqrt(yy)) : 0;
      default: return NaN;
    }
  }
  const scores = complete ? Array.from({ length: dual.cols }, (_, j) => similarity(j)) : [];
  const mean = scores.reduce((s, v) => s + v, 0) / dual.cols;
  const centered = scores.map((v, j) => colMeans.length ? v - mean - (colMeans[j] ?? 0) + overall : v);
  const weight = (i: number, j: number) => dual.data[i * dual.cols + j];
  const choices = Array.from({ length: dual.rows }, (_, i) => 'Component ' + (i + 1));
  return {
    rule: (colMeans.length ? 'Centered kernel' : 'Kernel') + ' × dual weights',
    settings: kernel + ' · ' + dual.cols + ' reference samples' + (precomputed || kernel === 'linear' || kernel === 'cosine' ? '' : ' · γ ' + display(gamma)),
    selector: { label: 'Component', choices, outputs: ctx.step ? choices.map((_, i) => output(i)) : undefined },
    panel: i => ({
      detail: ctx.step ? 'Output ' + display(output(i)) + (colMeans.length && complete ? ' · Row mean ' + display(mean) : '') : undefined,
      headings: ['Sample', 'Dual weight', ...(colMeans.length ? ['Fitted mean'] : []),
        ...(ctx.step ? ['Similarity', ...(colMeans.length ? ['Centered'] : []), 'Product'] : [])],
      metric: complete ? 'Contribution' : 'Weight',
      items: Array.from({ length: dual.cols }, (_, j) => {
        const w = weight(i, j), product = complete ? centered[j] * w : undefined;
        return {
          cells: [j, w, ...(colMeans.length ? [colMeans[j]] : []),
            ...(ctx.step ? [scores[j], ...(colMeans.length ? [centered[j]] : []), product] : [])], bar: product ?? w
        };
      })
    }),
    explain: i => !complete ? partial : {
      feature: choices[i], formula: 'Sum of ' + dual.cols + ' kernel products',
      terms: centered.slice(0, 50).map((v, j) => 'Sample ' + j + ' · ' + display(v) + ' × ' + display(weight(i, j)))
    },
  };
}
