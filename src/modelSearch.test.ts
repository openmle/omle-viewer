import { expect, test } from 'vitest';
import type { OMLEModel } from '@openmle/omle';
import { indexModel, searchModel } from './modelSearch.ts';
import { initialState, reducer } from './state.ts';
import { buildGraphData } from './components/graph/layout.ts';

const model: OMLEModel = {
  inputs: [{ name: 'values', type: { dtype: 'FLOAT64', shape: [-1, 3] },
    features: [{ name: 'temp' }, { range: { prefix: 'col', start: 1, end: 3, width: 2 } }],
  }],
  nodes: [
    { name: 'normalize', op: 'Scale' },
    { name: 'pipeline', inputs: [{ name: { value: 'values' } }], outputs: [{ name: 'score' }],
      composite: {
        input_aliases: [{ from_name: 'values', to_name: 'x' }],
        output_aliases: [{ from_name: 'logits', to_name: 'score' }],
        nodes: [{ name: 'normalize', op: 'Scale' }, {
          name: 'classifier', composite: { nodes: [{ name: 'weights', op: 'Constant' }] },
        }],
      },
    },
  ],
  outputs: [{ name: 'score' }],
  tensor_entries: [{ id: 'scale_bias' }, { id: 'scale' }],
};
const items = indexModel(model);

test('search ranks exact and prefix matches before operator matches', () => {
  expect(searchModel(items, '  ScAlE ').map(m => m.label)).toEqual([
    'scale', 'scale_bias', 'normalize', 'normalize',
  ]);
  expect(searchModel(items, 'unknown')).toEqual([]);
  expect(searchModel(items, '')).toEqual(items);
});

test('feature ranges select their source feature by index', () => {
  expect(searchModel(items, 'col02')[0].selection).toEqual({ kind: 'feature', id: 'col02', index: 1 });
  expect(searchModel(items, 'col03')).toEqual([]);
});

test('scope terms distinguish nested nodes and aliased terminals use the visible graph IDs', () => {
  const graph = buildGraphData(model, null, new Set(), ['pipeline']);
  const input = searchModel(items, 'pipeline input values')[0];
  expect(input.label).toBe('values');
  expect(input.selection).toEqual({ kind: 'input', id: 'x', compositePath: ['pipeline'] });
  expect(searchModel(items, 'pipeline input x')[0]).toBe(input);
  for (const [query, key] of [['normalize pipeline', 'node:normalize'], ['input x', 'input:x'], ['output logits', 'output:logits']]) {
    const [result] = searchModel(items, query);
    const { kind, id, compositePath } = result.selection;
    expect(compositePath).toEqual(['pipeline']);
    expect(`${kind}:${id}`).toBe(key);
    expect(graph.nodes.get(key)?.label).toBe(result.label);
  }
});

test('locating a result opens its full breadcrumb path and updates inspector history', () => {
  const selection = searchModel(items, 'weights')[0].selection;
  const nested = reducer(initialState, { type: 'LOCATE', selection });
  expect(nested.navHistory.map(entry => entry.label)).toEqual(['Top Graph', 'pipeline', 'classifier']);
  expect(nested.navCursor).toBe(2);
  expect(nested.selection).toBe(selection);
  const top = reducer(nested, { type: 'LOCATE', selection: { kind: 'input', id: 'values' } });
  expect(top.navCursor).toBe(0);
  expect(top.navHistory).toEqual(initialState.navHistory);
  expect(top.selectionHistory[1]).toBe(selection);
});
