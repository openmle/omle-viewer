import { Engine, type InferenceInput, type Node, type OMLEModel, type SerializedTensor, type SteppedResult, type StepSnapshot } from '@openmle/omle';
import { inputRefs } from './components/featureContext.ts';
import { fieldColumn, refLabel, width } from './transformations.ts';

// Published engines before the configurable capture API always record 50.
export const captureLimits = 'defaultTraceLimit' in Engine ? [50, 256, 1024, 4096] : [50];

export function runForDebug(model: OMLEModel, inputs: InferenceInput, limit: number) {
  const engine: { runWithSteps(data: InferenceInput, options?: { maxTensorElements: number }): SteppedResult } = new Engine(model);
  return engine.runWithSteps(inputs, { maxTensorElements: limit });
}

// Snapshots store the producer's whole tensor. Select only the columns the
// consumer reads, leaving the original available to other nodes and explanations.
export function debugColumns(model: OMLEModel, scope: string[] | undefined, tensor: SerializedTensor,
                             value: string, fields: string[]): SerializedTensor {
  if (!fields.length) return tensor;
  const rows = tensor.shape[0] ?? 0;
  const shape = fields.length === 1 ? [rows] : [rows, fields.length];
  if (!tensor.data) return { ...tensor, shape };
  const stride = width(tensor);
  const columns = fields.map(field => stride === 1 ? 0 : fieldColumn(model, { value, field }, scope));
  const data: NonNullable<SerializedTensor['data']> = [];
  // Stop at the first uncaptured cell to preserve row alignment in partial traces.
  for (let row = 0; row < rows; row++) {
    for (const column of columns) {
      const index = row * stride + column;
      if (column < 0 || column >= stride || index >= tensor.data.length) return { ...tensor, shape, data };
      data.push(tensor.data[index]);
    }
  }
  return { ...tensor, shape, data };
}

export function debugInputs(model: OMLEModel | null, scope: string[] | undefined, node: Node | null,
                            step: StepSnapshot): [string, SerializedTensor][] {
  if (!model || !node?.inputs?.some(i => i.name?.field)) return Object.entries(step.inputs);
  const entries = new Map<string, SerializedTensor>();
  for (const ref of inputRefs(node)) {
    const tensor = step.inputs[ref.value];
    const label = refLabel(ref);
    if (!tensor || entries.has(label)) continue;
    entries.set(label, ref.field ? debugColumns(model, scope, tensor, ref.value, [ref.field]) : tensor);
  }
  return [...entries];
}

export function captureLabel(tensor: SerializedTensor) {
  if (!tensor.data || tensor.shape.some(d => d < 0)) return;
  const total = tensor.shape.reduce((n, d) => n * d, 1);
  if (tensor.data.length < total) return tensor.data.length + ' of ' + total + ' values captured';
}

export function firstWarning(steps: StepSnapshot[]): string | undefined {
  for (const step of steps) {
    if (step.warnings.length) return step.nodeName + ' · ' + step.warnings[0];
    const child = step.children && firstWarning(step.children);
    if (child) return child;
  }
}

export function traceStats(tensor: SerializedTensor) {
  if (!tensor.data) return;
  let min = Infinity, max = -Infinity, missing = 0, numeric = false;
  for (const value of tensor.data) {
    if (typeof value === 'number') numeric = true;
    if (value == null || Number.isNaN(value)) missing++;
    else if (typeof value === 'number') {
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  return numeric ? { min: min <= max ? min : undefined, max: min <= max ? max : undefined, missing } : undefined;
}
