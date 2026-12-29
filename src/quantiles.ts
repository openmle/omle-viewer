import type { Node, OMLEModel } from '@openmle/omle';
import { display } from './calculation.ts';
import { tvShape } from './components/shared/tensorValue.ts';
import { attributeValues, type Cell } from './transformations.ts';

export function quantileTable(model: OMLEModel, node: Node) {
  const attr = (key: string) => node.attributes?.find(a => a.name === key);
  const levels = attributeValues(model, node, 'quantiles').map(Number);
  const references = attributeValues(model, node, 'references').map(Number);
  const shape = tvShape(attr('references'), model);
  const width = levels.length;
  const count = references.length / width;
  if (!width || !count || !Number.isInteger(count) ||
      (shape.length && (shape.length !== 2 || shape[0] !== count || shape[1] !== width)) ||
      levels.some((q, i) => !Number.isFinite(q) || q < 0 || q > 1 || q < levels[i - 1])) return;
  const normal = attr('output_distribution')?.s === 'normal';
  function feature(index: number) {
    if (index < 0 || index >= count) return;
    const values = references.slice(index * width, (index + 1) * width);
    if (values.some((v, i) => !Number.isFinite(v) || v < values[i - 1])) return;
    return { values, levels, normal };
  }
  return { count, normal, feature };
}

type Curve = { values: number[]; levels: number[]; normal: boolean };

// The runtime averages forward and reverse interpolation at repeated values.
// Normal output snaps near the endpoints before applying the inverse CDF.
export function quantilePosition({ values, levels, normal }: Curve, input: Cell) {
  if (typeof input !== 'number' || Number.isNaN(input)) return;
  const last = values.length - 1;
  let lo: number, hi: number, q: number, formula: string;
  const lower = normal ? input - 1e-7 < values[0] : input <= values[0];
  const upper = normal ? input + 1e-7 > values[last] : input >= values[last];
  if (lower || upper) {
    lo = hi = lower ? 0 : last;
    q = !normal && input !== values[lo] ? levels[lo] : lower ? 0 : 1;
    formula = (lower ? 'Lower' : 'Upper') + ' endpoint · q = ' + q;
  } else {
    hi = values.findIndex(v => v >= input);
    if (values[hi] === input) {
      lo = hi;
      while (hi < last && values[hi + 1] === input) hi++;
      q = (levels[hi] + levels[lo]) / 2;
      formula = lo === hi ? 'q = ' + display(q)
        : 'Tied values · q = (' + display(levels[lo]) + ' + ' + display(levels[hi]) + ') / 2';
    } else {
      lo = hi - 1;
      const fraction = (input - values[lo]) / (values[hi] - values[lo]);
      q = levels[lo] + fraction * (levels[hi] - levels[lo]);
      formula = 'q = ' + display(levels[lo]) + ' + (' + input + ' − ' + values[lo] + ') / (' +
        values[hi] + ' − ' + values[lo] + ') × ' + display(levels[hi] - levels[lo]);
    }
  }
  if (lo !== hi) formula += ' ≈ ' + display(q);
  if (normal) formula += ' · clipped Φ⁻¹(q)';
  return { lo, hi, q, input, formula };
}
