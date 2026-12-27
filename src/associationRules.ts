import type { Node, SerializedTensor } from '@openmle/omle';

export function isAssociationRules(node: Node) {
  return node.op === 'AssociationRules' && (!node.domain || node.domain === 'omle.ml');
}

export const metrics = ['confidence', 'support', 'lift'] as const;
export type Metric = typeof metrics[number];
export interface Rule {
  index: number;
  antecedent: string[];
  consequent: string[];
}

interface RuleSet {
  rules: Rule[];
  scores: Partial<Record<Metric, number[]>>;
  itemCount: number;
  consequentCount: number;
}

// Each side uses its own offsets into a flat string array. Validate before
// slicing so a broken offset cannot silently associate unrelated items.
export function readRules(node: Node): RuleSet | { error: string } {
  const attr = (name: string) => node.attributes?.find(a => a.name === name);
  function readSide(side: string) {
    const items = attr(side + 's')?.strings;
    const offsets = attr(side + '_offsets')?.ints;
    if (!Array.isArray(items) || !items.every((v): v is string => typeof v === 'string' && v.length > 0)
      || !Array.isArray(offsets) || offsets[0] !== 0 || offsets[offsets.length - 1] !== items.length
      || !offsets.every((v, i) => Number.isSafeInteger(v) && (!i || v > offsets[i - 1]))) return null;
    return { items, offsets };
  }
  const left = readSide('antecedent');
  const right = readSide('consequent');
  if (!left || !right || left.offsets.length !== right.offsets.length) {
    return { error: 'Cannot read the rules. Check the antecedent and consequent items and offsets in Raw.' };
  }
  const count = left.offsets.length - 1;
  const scores: RuleSet['scores'] = {};
  for (const metric of metrics) {
    const field = attr(metric);
    if (!field) continue;
    const values = field.float64s ?? field.float32s;
    if (!Array.isArray(values) || values.length !== count) return { error: `Expected one ${metric} value per rule.` };
    scores[metric] = values;
  }
  const rules = Array.from({ length: count }, (_, index) => ({
    index,
    antecedent: left.items.slice(left.offsets[index], left.offsets[index + 1]),
    consequent: right.items.slice(right.offsets[index], right.offsets[index + 1]),
  }));
  return {
    rules, scores, itemCount: new Set([...left.items, ...right.items]).size,
    consequentCount: new Set(right.items).size,
  };
}

// Debug snapshots are capped at 50 elements. Never match a partial basket.
export function capturedBaskets(input: SerializedTensor | undefined) {
  if (!input?.data || input.dtype !== 'STRING') return [];
  const { data } = input;
  const [rows, width = 1] = input.shape;
  if (width < 1 || rows < 1) return [];
  const count = Math.min(rows, Math.floor(data.length / width));
  return Array.from({ length: count }, (_, i) => new Set(
    data.slice(i * width, (i + 1) * width).filter((v): v is string => typeof v === 'string' && v !== ''),
  ));
}

// Match before filtering or sorting. Only the first matching rule to suggest
// a new item contributes it, even if the user sorts the table by confidence.
export function matchRules(rules: Rule[], basket: Set<string>) {
  const seen = new Set(basket);
  const matches = new Map<number, string[]>();
  for (const rule of rules) {
    if (!rule.antecedent.every(item => basket.has(item))) continue;
    const added: string[] = [];
    for (const item of rule.consequent) {
      if (seen.has(item)) continue;
      seen.add(item);
      added.push(item);
    }
    matches.set(rule.index, added);
  }
  return matches;
}
