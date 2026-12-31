import { describe, expect, it } from 'vitest';
import type { Tree, TreePathStep } from '@openmle/omle';
import { categoryRanges, decisionNodes, pageIndices, varianceAt } from './modelData.ts';

describe('model parameter tables', () => {
  it('includes the last categorical feature with per-feature offsets and counts', () => {
    const category_log_prob = {};
    const expected = [{ start: 0, count: 2 }, { start: 2, count: 3 }];
    expect(categoryRanges({ category_log_prob, category_offset: [0, 2], category_count: [2, 3] }, 5)).toEqual(expected);
    expect(categoryRanges({ category_log_prob, category_count: [2, 3] }, 5)).toEqual(expected);
    expect(categoryRanges({ category_log_prob, category_offset: [0, 2, 5] }, 5)).toEqual(expected);
  });

  it('reads per-feature variances from each supported covariance layout', () => {
    expect(varianceAt([1, 0, 0, 2, 3, 0, 0, 4], 'FULL', 2, 1, 1)).toBe(4);
    expect(varianceAt([1, 2, 3, 4], 'DIAGONAL', 2, 1, 0)).toBe(3);
    expect(varianceAt([1, 2], 'SPHERICAL', 2, 1, 1)).toBe(2);
  });

  it('keeps original unit and feature indices across partial matrix pages', () => {
    expect(pageIndices(66, 64, 64)).toEqual([64, 65]);
    expect(pageIndices(0, 0, 32)).toEqual([]);
  });
});

describe('decision paths', () => {
  const tree: Tree = { node_kind: ['BRANCH', 'LEAF', 'LEAF'], children_offset: [0], children_index: [1, 2] };
  it('includes the selected leaf after the last recorded split', () => {
    const step = { nodeIndex: 0, goLeft: false } as TreePathStep;
    expect([...decisionNodes(tree, [step])]).toEqual([0, 2]);
    expect([...decisionNodes(tree, [{ ...step, goLeft: true }])]).toEqual([0, 1]);
  });
  it('distinguishes an empty path from a single-leaf tree', () => {
    expect([...decisionNodes(tree, [])]).toEqual([]);
    expect([...decisionNodes({ node_kind: ['LEAF'] }, [])]).toEqual([0]);
  });
});
