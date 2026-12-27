import { modelEntry } from './modelViewer.ts';
import { describe, expect, it } from 'vitest';
import { Engine, type Node, type OMLEModel } from '@openmle/omle';
import { capturedBaskets, isAssociationRules, matchRules, readRules } from './associationRules.ts';
import { findNodeAtPath, getIcon } from './components/graph/layout.ts';

const node: Node = {
  name: 'recommend', domain: 'omle.ml', op: 'AssociationRules',
  inputs: [{ name: { value: 'items' } }], outputs: [{ name: 'suggestions' }],
  attributes: [
    { name: 'antecedents', strings: ['01', 'B', 'B', 'C'] },
    { name: 'antecedent_offsets', ints: [0, 2, 3, 4] },
    { name: 'consequents', strings: ['C', 'D', 'D', 'E', 'F'] },
    { name: 'consequent_offsets', ints: [0, 2, 4, 5] },
    { name: 'confidence', float64s: [0.5, 0.9, 1] },
    { name: 'lift', float32s: [1, 2, 3] },
  ],
};

describe('AssociationRules', () => {
  it('opens the operator in its composite scope even with duplicate node names', () => {
    const other = { ...node, domain: 'other' };
    expect(isAssociationRules(other)).toBe(false);
    expect(getIcon(node)).toBe('🛒');
    const { view } = modelEntry(node, ['pre'])!;
    if (view.kind !== 'association_rules') throw Error('wrong view');
    const nodes = [other, { name: 'pre', composite: { nodes: [node] } }];
    expect(findNodeAtPath(nodes, view.compositePath, view.nodeName)).toBe(node);
  });

  it('decodes independent item boundaries, preserving order and optional scores', () => {
    expect(readRules(node)).toEqual({
      itemCount: 6, consequentCount: 4,
      rules: [
        { index: 0, antecedent: ['01', 'B'], consequent: ['C', 'D'] },
        { index: 1, antecedent: ['B'], consequent: ['D', 'E'] },
        { index: 2, antecedent: ['C'], consequent: ['F'] },
      ],
      scores: { confidence: [0.5, 0.9, 1], lift: [1, 2, 3] },
    });
  });

  it('handles a valid empty rule set', () => {
    expect(readRules({ ...node, attributes: [
      { name: 'antecedents', strings: [] }, { name: 'antecedent_offsets', ints: [0] },
      { name: 'consequents', strings: [] }, { name: 'consequent_offsets', ints: [0] },
    ] })).toMatchObject({ rules: [], scores: {} });
  });

  it.each([
    { name: 'antecedent_offsets', ints: [1, 2, 3, 4] },
    { name: 'antecedent_offsets', ints: [0, 1, 1, 4] },
    { name: 'consequent_offsets', ints: [0, 1, 5] },
    { name: 'consequent_offsets', ints: [0, 1, 2, 6] },
    { name: 'antecedents', strings: ['A', null, 'B', 'C'] },
    { name: 'support', float32s: [0.2] },
  ])('rejects malformed $name', field => {
    expect(readRules({ ...node, attributes: [field, ...node.attributes!.filter(a => a.name !== field.name)] }))
      .toHaveProperty('error');
  });

  it('treats a vector as one item per row and skips incomplete snapshots', () => {
    expect(capturedBaskets({ dtype: 'STRING', shape: [2], data: ['B', ''] }))
      .toEqual([new Set(['B']), new Set()]);
    expect(capturedBaskets({ dtype: 'STRING', shape: [2, 2], data: ['01', '', 'C'] }))
      .toEqual([new Set(['01'])]);
  });

  it('attributes each recommendation to its first matching rule and agrees with the engine', () => {
    const model: OMLEModel = {
      inputs: [{ name: 'items', type: { dtype: 'STRING', shape: [-1, -1] } }],
      nodes: [node], outputs: [{ name: 'suggestions' }],
    };
    const { steps, output } = new Engine(model).runWithSteps({
      items: { dtype: 'STRING', shape: [4, 3], data: ['01', 'B', 'B', 'B', 'E', 'D', 'C', '01', '', '', '', ''] },
    });
    const parsed = readRules(node);
    if ('error' in parsed) throw Error(parsed.error);
    const baskets = capturedBaskets(steps[0].inputs.items);
    const results = baskets.map(basket => matchRules(parsed.rules, basket));
    expect([...results[0]]).toEqual([[0, ['C', 'D']], [1, ['E']]]);
    expect([...results[1]]).toEqual([[1, []]]);
    expect([...results[2]]).toEqual([[2, ['F']]]);
    expect(results[3].size).toBe(0);
    const expected = results.flatMap(result => {
      const items = Array.from(result.values()).flat();
      return [...items, ...Array(parsed.consequentCount - items.length).fill('')];
    });
    expect(output.suggestions.data).toEqual(expected);
  });
});
