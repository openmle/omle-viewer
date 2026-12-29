import type { Cell } from './transformations.ts';

export type Calculation = { formula: string; feature?: string; terms?: string[] };
export type OutputCalculation = Calculation & { name: string; value: Cell };
export type Formula = (column: number, name: string) => Calculation | undefined;

export function display(v: Cell): string {
  if (v === undefined) return '—';
  if (typeof v === 'number' && Number.isFinite(v)) return String(Number(v.toPrecision(6)));
  return typeof v === 'string' ? JSON.stringify(v) : String(v);
}

export function vector(values: Cell[]) {
  return '[' + values.slice(0, 6).map(display).join(', ') + (values.length > 6 ? ', …' : '') + ']';
}
