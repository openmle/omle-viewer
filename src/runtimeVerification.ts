import { Engine, scalarToNumber, tensorToData } from '@openmle/omle';
import type { OMLEModel, Tensor, TensorData, VerificationCase } from '@openmle/omle';

type Cell = TensorData['data'][number];

interface Mismatch {
  index: number;
  expected: Cell;
  actual: Cell;
  error?: number;
  tolerance?: number;
}

export interface OutputDiff {
  name: string;
  shape: number[];
  mismatches: Mismatch[];
  problem?: string;
  actualData?: TensorData['data'];
  pass: boolean;
}

export type CaseResult =
  | { status: 'pass'; durationMs: number }
  | { status: 'fail'; diffs: OutputDiff[]; durationMs: number }
  | { status: 'error'; message: string; canDebug: boolean; durationMs: number | null };

export function totalInferenceMs(results: CaseResult[]): number | null {
  let total: number | null = null;
  for (const { durationMs } of results) {
    if (durationMs !== null) total = (total ?? 0) + durationMs;
  }
  return total;
}

// OMLE exporters use both [N] and [N, 1] for a single output column.
function columnShape(shape: number[]) {
  return shape.length === 2 && shape[1] === 1 ? [shape[0]] : shape;
}

export function compareTensors(actual: TensorData, expected: TensorData, atol: number, rtol: number, name: string): OutputDiff {
  const shape = expected.shape;
  const mismatches: Mismatch[] = [];
  const a = actual.data, e = expected.data;
  const actualShape = columnShape(actual.shape), expectedShape = columnShape(shape);
  if (a.length !== e.length || actualShape.length !== expectedShape.length || actualShape.some((v, i) => v !== expectedShape[i])) {
    const describe = (t: TensorData) => `[${t.shape.join(' × ')}] (${t.data.length} values)`;
    const problem = `Expected ${describe(expected)}. Runtime returned ${describe(actual)}.`;
    return { name, shape, pass: false, problem, mismatches, actualData: a };
  }
  for (let i = 0; i < e.length; i++) {
    const x = a[i], y = e[i];
    if (x === y || (Number.isNaN(x) && Number.isNaN(y))) continue;
    if (typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y)) {
      const error = Math.abs(x - y);
      const tolerance = atol + rtol * Math.abs(y);
      if (error > tolerance) mismatches.push({ index: i, expected: y, actual: x, error, tolerance });
    } else {
      // Exact comparison for strings, booleans, nulls and non-finite numbers.
      mismatches.push({ index: i, expected: y, actual: x });
    }
  }
  return { name, shape, pass: !mismatches.length, mismatches };
}

function tensorIndex(model: OMLEModel) {
  const tensors = new Map(model.tensor_entries?.map(t => [t.id, t.dense]));
  return (id: string): Tensor => {
    const tensor = tensors.get(id);
    if (!tensor) throw new Error(`No dense tensor for reference "${id}".`);
    return tensor;
  };
}

function caseInputs(model: OMLEModel, vc: VerificationCase, resolve: (id: string) => Tensor) {
  const inputs: Record<string, TensorData> = Object.create(null);
  for (const [i, ref] of (vc.inputs ?? []).entries()) {
    const tensor = resolve(ref.id);
    const spec = model.inputs?.[i];
    const name = tensor.name || spec?.name || ref.id;
    const td = tensorToData(tensor);
    // Match the declared column rank so Debug can validate the same batch.
    if (spec?.type?.shape?.length === 1) td.shape = columnShape(td.shape);
    inputs[name] = td;
  }
  for (const spec of model.inputs ?? []) {
    if (!inputs[spec.name]) throw new Error(`Missing verification input "${spec.name}".`);
  }
  return inputs;
}

export function verificationInputJson(model: OMLEModel, vc: VerificationCase) {
  const inputs = caseInputs(model, vc, tensorIndex(model));
  return JSON.stringify(inputs, (_, v) => {
    if (ArrayBuffer.isView(v)) return Array.from(v as Float64Array);
    // The runtime converts these strings back to numbers. JSON null becomes zero.
    return typeof v === 'number' && !Number.isFinite(v) ? String(v) : v;
  }, 2);
}

export function createVerifier(model: OMLEModel) {
  const resolve = tensorIndex(model);
  const tolerance = model.verification?.tolerance;
  const atol = tolerance?.atol != null ? scalarToNumber(tolerance.atol) : 1e-6;
  const rtol = tolerance?.rtol != null ? scalarToNumber(tolerance.rtol) : 1e-5;
  let engine: Engine | undefined;
  return (vc: VerificationCase): CaseResult => {
    let canDebug = false;
    let durationMs: number | null = null;
    try {
      if (!Number.isFinite(atol) || !Number.isFinite(rtol) || atol < 0 || rtol < 0) {
        throw new Error('Invalid verification tolerance.');
      }
      const inputs = caseInputs(model, vc, resolve);
      canDebug = true;
      if (!vc.expected_outputs?.length) throw new Error('This case has no expected outputs.');
      engine ??= new Engine(model);
      // Measure only runtime execution, including attempts that throw.
      let output;
      const start = performance.now();
      try {
        output = engine.run(inputs);
      } finally {
        durationMs = performance.now() - start;
      }
      const diffs: OutputDiff[] = [];
      for (const [i, ref] of vc.expected_outputs.entries()) {
        const tensor = resolve(ref.id);
        const name = tensor.name || model.outputs?.[i]?.name || ref.id;
        const actual = output[name];
        if (!actual) throw new Error(`The runtime did not return output "${name}".`);
        const diff = compareTensors(actual, tensorToData(tensor), atol, rtol, name);
        if (!diff.pass) diffs.push(diff);
      }
      return diffs.length ? { status: 'fail', diffs, durationMs } : { status: 'pass', durationMs };
    } catch (error) {
      return { status: 'error', message: error instanceof Error ? error.message : String(error), canDebug, durationMs };
    }
  };
}
