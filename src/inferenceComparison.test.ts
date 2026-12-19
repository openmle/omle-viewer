import { describe, expect, test } from 'vitest';
import type { OMLEModel, OutputSpec, TensorData } from '@openmle/omle';
import { formFields } from './inferenceForm.ts';
import { isOriginal, numericChange, outputChange, probabilityRows, sliderRange } from './inferenceComparison.ts';

const numbers = (...values: number[]): TensorData => ({
  dtype: 'FLOAT64', shape: [1, values.length], data: new Float64Array(values),
});

describe('what-if inputs', () => {
  test('compares numbers by value while keeping blanks and text distinct', () => {
    const [numeric, text] = formFields({ inputs: [
      { name: 'x', type: { dtype: 'FLOAT32', shape: [-1] } },
      { name: 'sku', type: { dtype: 'STRING', shape: [-1] } },
    ] });
    expect(isOriginal(numeric, '7.60', String(Math.fround(7.6)))).toBe(true);
    expect(isOriginal(numeric, '7.61', String(Math.fround(7.6)))).toBe(false);
    expect(isOriginal(numeric, '', '0')).toBe(false);
    expect(isOriginal(text, '01', '1')).toBe(false);
  });

  test('restricts sliders to a single finite range and respects open integer bounds', () => {
    const interval = { left_margin: { int_value: 0 }, right_margin: { int_value: 10 }, closure: 'OPEN_OPEN' as const };
    const [field] = formFields({ inputs: [{ name: 'count', type: { dtype: 'INT64', shape: [-1] } }] });
    expect(sliderRange(field)).toBeUndefined();
    const continuous = { intervals: [interval] };
    field.feature = { domain: { continuous } };
    expect(sliderRange(field)).toEqual({ min: 1, max: 9, step: 1 });
    expect(sliderRange({ ...field, choices: [{ value: '2', label: 'Two' }] })).toBeUndefined();
    const range = sliderRange({ ...field, kind: 'number' });
    expect(range?.min).toBeGreaterThan(0);
    expect(range?.max).toBeLessThan(10);
    continuous.intervals.push(interval);
    expect(sliderRange(field)).toBeUndefined();
    continuous.intervals = [{ ...interval, right_margin: { int_value: Infinity } }];
    expect(sliderRange(field)).toBeUndefined();
  });
});

describe('what-if predictions', () => {
  const model: OMLEModel = {
    targets: [{ name: 'class', kind: 'BINARY', class_labels: [{ int_value: 0 }, { int_value: 1 }] }],
  };
  const prediction: OutputSpec = { name: 'prediction', role: 'PREDICTION' };

  test('keeps each original probability with its class when rankings flip', () => {
    const spec: OutputSpec = { name: 'proba', role: 'PROBABILITY', field_names: ['no', 'yes'] };
    const rows = probabilityRows(model, spec, numbers(0.2, 0.8), numbers(0.9, 0.1));
    expect(rows).toEqual([
      { label: 'yes', i: 1, value: 0.8, before: 0.1 },
      { label: 'no', i: 0, value: 0.2, before: 0.9 },
    ]);
    expect(numericChange(0.1, 0.8, true)).toBe('+70.0 pp');
    expect(numericChange(0.9, 0.2, true)).toBe('−70.0 pp');
    expect(numericChange(0.3, 0.3, true)).toBe('0 pp');
  });

  test('compares class labels and cluster IDs without subtracting their codes', () => {
    expect(outputChange(model, prediction, numbers(0), numbers(1))).toBe('Changed');
    expect(outputChange(model, prediction, numbers(1), numbers(1))).toBe('Same');
    expect(outputChange({}, { name: 'cluster', role: 'ENTITY_ID' }, numbers(1), numbers(3))).toBe('Changed');
  });

  test('reports signed differences for regression and numeric scores', () => {
    expect(outputChange({}, prediction, numbers(19.25), numbers(15))).toBe('−4.25');
    expect(outputChange(model, prediction, numbers(0.2), numbers(0.8))).toBe('+0.6');
    expect(outputChange({}, prediction, numbers(2), numbers(NaN))).toBe('—');
  });
});
