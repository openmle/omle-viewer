import { describe, expect, test } from 'vitest';
import { Engine, type OMLEModel } from '@openmle/omle';
import { displayValue, formFields, formPayload, sampleInputs, sampleValues } from './inferenceForm.ts';

describe('live inference inputs', () => {
  test('prefers valid domain labels and keeps numeric categories and booleans typed', () => {
    const model: OMLEModel = {
      inputs: [
        { name: 'level', type: { dtype: 'INT32', shape: [-1] }, features: [{
          domain: { discrete: { values: [
            { value: { int_value: 2 }, description: 'Medium' },
            { value: { int_value: 3 }, property: 'INVALID' },
            { value: { int_value: 0 }, property: 'MISSING' },
          ] } },
        }] },
        { name: 'enabled', type: { dtype: 'BOOL', shape: [-1] } },
      ],
      nodes: [{ name: 'enc', op: 'OneHotEncoder', inputs: [{ name: { value: 'level' } }],
        attributes: [{ name: 'categories', strings: ['0', '1', '2'] }] }],
    };
    const fields = formFields(model);
    expect(fields[0].choices).toEqual([{ value: '2', label: 'Medium' }]);
    expect(fields[1].choices.map(c => c.label)).toEqual(['True', 'False']);
    expect(formPayload(model, fields, ['2', 'false']).payload).toEqual({
      level: { data: [2], dtype: 'INT32', shape: [1] },
      enabled: { data: [false], dtype: 'BOOL', shape: [1] },
    });
    expect(formPayload(model, fields, ['3', 'false']).payload).toBeNull();
  });

  test('splits categories in a nested encoder across its aliased input columns', () => {
    const model: OMLEModel = {
      inputs: ['color', 'size', 'note'].map(name => ({ name, type: { dtype: 'STRING', shape: [-1] } })),
      tensor_entries: [{ id: 'vocab', dense: { type: { dtype: 'STRING', shape: [4] }, string_data: ['red', 'blue', 'S', 'L'] } }],
      nodes: [{ name: 'prep', composite: {
        input_aliases: [{ from_name: 'color', to_name: 'c' }],
        nodes: [{ name: 'enc', op: 'OrdinalEncoder', inputs: [{ name: { value: 'c' } }, { name: { value: 'size' } }],
          attributes: [
            { name: 'categories', tensor_ref: { id: 'vocab' } },
            { name: 'category_offsets', tensor: { int64_data: [0, 2, 4] } },
          ] }],
      } }],
    };
    const fields = formFields(model);
    expect(fields.map(f => f.choices.map(c => c.value))).toEqual([['red', 'blue'], ['S', 'L'], []]);
    expect(fields[2].kind).toBe('text');
  });

  test('preserves float32 sample precision while displaying a shorter decimal', () => {
    const model: OMLEModel = {
      inputs: [{ name: 'X', type: { dtype: 'FLOAT32', shape: [-1, 2] },
        features: [{ range: { prefix: 'x', start: 1, end: 3, width: 2 } }] }],
      sample_inputs: { cases: [{ inputs: [{ id: 'row' }] }] },
      tensor_entries: [{ id: 'row', dense: { type: { dtype: 'FLOAT32', shape: [1, 2] }, float32_data: [Math.fround(7.6), 3] } }],
    };
    const fields = formFields(model);
    expect(fields.map(f => f.label)).toEqual(['x01', 'x02']);
    const values = sampleValues(model, fields, 0);
    expect(displayValue(fields[0], values[0])).toBe('7.6');
    values[1] = '4';
    expect(formPayload(model, fields, values).payload?.X).toEqual({
      dtype: 'FLOAT32', shape: [1, 2], data: [Math.fround(7.6), 4],
    });
  });

  test('blocks incomplete or out-of-range fields before prediction', () => {
    const model: OMLEModel = { inputs: [
      { name: 'count', type: { dtype: 'UINT8', shape: [-1] } },
      { name: 'ratio', type: { dtype: 'FLOAT64', shape: [-1] }, features: [{
        domain: { continuous: { intervals: [
          { left_margin: { int_value: 0 }, right_margin: { int_value: 1 }, closure: 'OPEN_CLOSED' },
        ] } },
      }] },
    ] };
    const fields = formFields(model);
    for (const row of [['', '1'], ['-1', '1'], ['256', '1'], ['1.2', '1'], ['1', 'NaN'], ['1', '0']]) {
      expect(formPayload(model, fields, row).payload).toBeNull();
    }
    expect(formPayload(model, fields, ['255', '1']).payload).toBeTruthy();
  });

  test('passes missing sample values to the imputer across a Debug JSON round trip', () => {
    const model: OMLEModel = {
      inputs: [{ name: 'age', type: { dtype: 'FLOAT64', shape: [-1] } }],
      outputs: [{ name: 'filled' }],
      nodes: [{ name: 'fill', op: 'Imputer', inputs: [{ name: { value: 'age' } }],
        outputs: [{ name: 'filled' }], attributes: [{ name: 'fill_value', f64: 32 }] }],
      sample_inputs: { cases: [{ inputs: [{ id: 'blank' }] }] },
      tensor_entries: [{ id: 'blank', dense: { float64_data: [NaN], type: { dtype: 'FLOAT64', shape: [1] } } }],
    };
    const fields = formFields(model);
    const values = sampleValues(model, fields, 0);
    expect(values).toEqual(['']);
    const { payload } = formPayload(model, fields, values);
    const engine = new Engine(model);
    const output = engine.runWithSteps(JSON.parse(JSON.stringify(payload))).output;
    expect(output.filled.data[0]).toBe(32);
    expect(output).toEqual(engine.run(sampleInputs(model, 0)));
  });

  test('packs a variable-width string basket into one row', () => {
    const model: OMLEModel = { inputs: [{ name: 'items', type: { dtype: 'STRING', shape: [-1, -1] } }] };
    const fields = formFields(model);
    expect(formPayload(model, fields, [' , ']).payload).toBeNull();
    expect(formPayload(model, fields, ['031, A, ']).payload?.items).toEqual({
      dtype: 'STRING', shape: [1, 2], data: ['031', 'A'],
    });
  });
});
