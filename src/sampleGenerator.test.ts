// Unit tests for sampleGenerator.ts — sample input generation from model schema.

import { describe, test, expect } from 'vitest';
import { generateFormValues, generateSampleInput } from './sampleGenerator.js';
import { formFields, formPayload } from './inferenceForm.ts';
import type { OMLEModel } from '@openmle/omle';

// ── helpers ───────────────────────────────────────────────────────────────────

function parse(model: Parameters<typeof generateSampleInput>[0]): Record<string, unknown> {
  return JSON.parse(generateSampleInput(model));
}

describe('generateFormValues', () => {
  test('respects encoder choices and open intervals for individual matrix columns', () => {
    const model: OMLEModel = {
      inputs: [
        { name: 'color', type: { dtype: 'STRING', shape: [-1] } },
        { name: 'X', type: { dtype: 'INT32', shape: [-1, 2] }, features: [2, 8].map(i => ({ name: 'x' + i,
          domain: { continuous: { intervals: [{
            left_margin: { int_value: i }, right_margin: { int_value: i + 2 }, closure: 'OPEN_OPEN' as const,
          }] } },
        })) },
        { name: 'flag', type: { dtype: 'BOOL', shape: [-1] } },
      ],
      nodes: [{ name: 'encode', op: 'OrdinalEncoder', inputs: [{ name: { value: 'color' } }],
        attributes: [{ name: 'categories', strings: ['red', 'blue'] }] }],
    };
    const fields = formFields(model);
    const values = generateFormValues(model, fields);
    expect(['red', 'blue']).toContain(values[0]);
    expect(values.slice(1, 3)).toEqual(['3', '9']);
    const { payload } = formPayload(model, fields, values);
    expect(payload?.X.data).toEqual([3, 9]);
    expect(typeof payload?.flag.data[0]).toBe('boolean');
  });

  test('generates a basket that matches a stored rule', () => {
    const model: OMLEModel = {
      inputs: [{ name: 'items', type: { dtype: 'STRING', shape: [-1, -1] } }],
      nodes: [{ name: 'rules', op: 'AssociationRules', inputs: [{ name: { value: 'items' } }], attributes: [
        { name: 'antecedents', strings: ['01', 'B'] }, { name: 'antecedent_offsets', ints: [0, 2] },
        { name: 'consequents', strings: ['C'] }, { name: 'consequent_offsets', ints: [0, 1] },
      ] }],
    };
    const fields = formFields(model);
    const values = generateFormValues(model, fields);
    expect(values).toEqual(['01, B']);
    expect(formPayload(model, fields, values).payload?.items.data).toEqual(['01', 'B']);
    expect(parse(model).items).toEqual({ dtype: 'STRING', shape: [1, 2], data: ['01', 'B'] });
  });
});

// ── generateSampleInput ───────────────────────────────────────────────────────

describe('generateSampleInput', () => {
  test('empty model returns empty object', () => {
    expect(parse({})).toEqual({});
  });

  test('model with declared input and shape generates array', () => {
    const model: OMLEModel = {
      inputs: [{ name: 'x', type: { dtype: 'FLOAT32', shape: [4] } }],
    };
    const result = parse(model);
    expect(Array.isArray(result['x'])).toBe(true);
    expect((result['x'] as unknown[]).length).toBe(4);
  });

  test('scalar input (empty shape) generates a scalar', () => {
    const model: OMLEModel = {
      inputs: [{ name: 'flag', type: { dtype: 'FLOAT32', shape: [] } }],
    };
    const result = parse(model);
    expect(typeof result['flag']).toBe('number');
  });

  test('2D shape generates nested array', () => {
    const model: OMLEModel = {
      inputs: [{ name: 'mat', type: { dtype: 'FLOAT32', shape: [2, 3] } }],
    };
    const result = parse(model);
    const mat = result['mat'] as unknown[][];
    expect(Array.isArray(mat)).toBe(true);
    expect(mat.length).toBe(2);
    expect(mat[0].length).toBe(3);
  });

  test('dynamic batch dimension (-1) is treated as 1', () => {
    const model: OMLEModel = {
      inputs: [{ name: 'x', type: { dtype: 'FLOAT32', shape: [-1, 4] } }],
    };
    const result = parse(model);
    const rows = result['x'] as unknown[][];
    expect(rows.length).toBe(1);
    expect(rows[0].length).toBe(4);
  });

  test('STRING dtype produces string values', () => {
    const model: OMLEModel = {
      inputs: [{ name: 'text', type: { dtype: 'STRING', shape: [1] } }],
    };
    const result = parse(model);
    const arr = result['text'] as string[];
    expect(typeof arr[0]).toBe('string');
  });

  test('BOOL dtype produces boolean values', () => {
    const model: OMLEModel = {
      inputs: [{ name: 'flag', type: { dtype: 'BOOL', shape: [] } }],
    };
    const result = parse(model);
    expect(typeof result['flag']).toBe('boolean');
  });

  test('INT dtype produces integer values', () => {
    const model: OMLEModel = {
      inputs: [{ name: 'count', type: { dtype: 'INT64', shape: [] } }],
    };
    const result = parse(model);
    expect(Number.isInteger(result['count'])).toBe(true);
  });

  test('discrete domain picks a valid value', () => {
    const model: OMLEModel = {
      inputs: [{
        name: 'cat',
        type: { dtype: 'FLOAT32', shape: [] },
        features: [
          {
            domain: {
              discrete: {
                values: [
                  { value: { double_value: 1.0 } },
                  { value: { double_value: 2.0 } },
                  { value: { double_value: 3.0 } },
                ],
              },
            },
          },
        ],
      }],
    };
    const result = parse(model);
    expect([1, 2, 3]).toContain(result['cat']);
  });

  test('continuous interval generates value in range', () => {
    const model: OMLEModel = {
      inputs: [{
        name: 'temp',
        type: { dtype: 'FLOAT32', shape: [] },
        features: [
          {
            domain: {
              continuous: {
                intervals: [
                  {
                    left_margin: { double_value: 5.0 },
                    right_margin: { double_value: 7.0 },
                    closure: 'CLOSED_CLOSED',
                  },
                ],
              },
            },
          },
        ],
      }],
    };
    // Run a few times to confirm the value is always in [5, 7]. The range is
    // deliberately not [0, 1] — those are the fallbacks used when the margins
    // cannot be read, so this would pass even if they were ignored.
    for (let i = 0; i < 10; i++) {
      const result = parse(model);
      const val = result['temp'] as number;
      expect(val).toBeGreaterThanOrEqual(5);
      expect(val).toBeLessThanOrEqual(7);
    }
  });

  test('string discrete domain picks a valid string', () => {
    const model: OMLEModel = {
      inputs: [{
        name: 'color',
        type: { dtype: 'STRING', shape: [] },
        features: [
          {
            domain: {
              discrete: {
                values: [
                  { value: { string_value: 'red' } },
                  { value: { string_value: 'blue' } },
                ],
              },
            },
          },
        ],
      }],
    };
    const result = parse(model);
    expect(['red', 'blue']).toContain(result['color']);
  });

  test('a matrix input takes its range features\' domains column by column', () => {
    const model: OMLEModel = {
      inputs: [{
        name: 'X',
        type: { dtype: 'FLOAT32', shape: [-1, 3] },
        features: [{
          range: { prefix: 'f_', start: 0, end: 3 },
          domain: { discrete: { values: [{ value: { double_value: 4.0 } }] } },
        }],
      }],
    };
    const rows = parse(model)['X'] as number[][];
    expect(rows).toEqual([[4, 4, 4]]);
  });

  test('result is valid JSON', () => {
    const model: OMLEModel = {
      inputs: [{ name: 'x', type: { dtype: 'FLOAT32', shape: [3] } }],
    };
    // generateSampleInput returns a JSON string
    const str = generateSampleInput(model);
    expect(() => JSON.parse(str)).not.toThrow();
  });

  test('multiple inputs each get their own key', () => {
    const model: OMLEModel = {
      inputs: [
        { name: 'a', type: { dtype: 'FLOAT32', shape: [2] } },
        { name: 'b', type: { dtype: 'FLOAT32', shape: [3] } },
      ],
    };
    const result = parse(model);
    expect(Object.keys(result)).toContain('a');
    expect(Object.keys(result)).toContain('b');
    expect((result['a'] as unknown[]).length).toBe(2);
    expect((result['b'] as unknown[]).length).toBe(3);
  });
});
