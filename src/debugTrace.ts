import { Engine, type InferenceInput, type OMLEModel, type SerializedTensor, type SteppedResult, type StepSnapshot } from '@openmle/omle';

// Published engines before the configurable capture API always record 50.
export const captureLimits = 'defaultTraceLimit' in Engine ? [50, 256, 1024, 4096] : [50];

export function runForDebug(model: OMLEModel, inputs: InferenceInput, limit: number) {
  const engine: { runWithSteps(data: InferenceInput, options?: { maxTensorElements: number }): SteppedResult } = new Engine(model);
  return engine.runWithSteps(inputs, { maxTensorElements: limit });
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
