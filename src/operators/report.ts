import type { Node, OMLEModel, StepSnapshot } from '@openmle/omle';
import { tvShape } from '../components/shared/tensorValue.ts';
import { attributeValues, cell, type Cell, type SourceSlot } from '../transformations.ts';
import type { Formula } from '../calculation.ts';

export interface Context {
  model: OMLEModel;
  node: Node;
  slots: SourceSlot[];
  step?: StepSnapshot;
  row: number;
}

export interface Item {
  cells: Cell[];
  active?: boolean;
  bar?: number;
}

export interface Plot {
  x: number[];
  series: { name: string; values: number[] }[];
  marker?: number;
  knots?: number[];
}

export interface Panel {
  headings: string[];
  items: Item[];
  detail?: string;
  plot?: Plot;
  metric?: string;
  empty?: string;
}

export interface Report {
  rule: string;
  settings?: string;
  selector?: { label: string; choices: string[]; initial?: number; outputs?: Cell[] };
  panel: (index: number) => Panel;
  explain: Formula;
}

export function parameters({ node, model, step, row, slots }: Context) {
  const attr = (key: string) => node.attributes?.find(a => a.name === key);
  const number = (key: string, fallback: number) => {
    const a = attr(key);
    return a?.f64 ?? a?.f32 ?? a?.i ?? fallback;
  };
  const text = (key: string, fallback: string) => attr(key)?.s ?? fallback;
  const flag = (key: string, fallback = false) => attr(key)?.b ?? fallback;
  const list = (key: string) => attributeValues(model, node, key);
  const numbers = (key: string) => list(key).map(Number);
  const matrix = (key: string) => {
    const shape = tvShape(attr(key), model);
    const data = numbers(key);
    if (!data.length || shape.length !== 2 || !(shape[0] > 0 && shape[1] > 0) ||
      shape[0] * shape[1] !== data.length) return;
    return { data, rows: shape[0], cols: shape[1] };
  };
  const name = (i: number) => slots[i]?.name ?? 'Feature ' + i;
  const input = (i: number) => slots[i]?.value;
  const output = (i: number, key = node.outputs?.[0]?.name) => cell(key ? step?.outputs[key] : undefined, row, i);
  return { attr, number, text, flag, list, numbers, matrix, name, input, output };
}

export const partial = { formula: 'A complete input row is required' };

export function unavailable(rule: string): Report {
  return { rule, panel: () => ({ headings: [], items: [], empty: rule }), explain: () => ({ formula: rule }) };
}
