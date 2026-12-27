import { describe, expect, it } from 'vitest';
import type { Tree } from '@openmle/omle';
import { extent, gaussianDensity, sampleRows, splitCounts } from './chartData.ts';

describe('split counts', () => {
  const trees: Tree[] = [
    { node_kind: ['BRANCH', 'BRANCH', 'LEAF'], split_feature: [1, 1, 0] },
    { node_kind: ['BRANCH', 'BRANCH'], split_feature: [0, 1] },
    { node_kind: ['LEAF'], split_feature: [0] },
  ];
  it('excludes unused split indices on leaves', () => {
    expect(splitCounts(trees, ['x', 'y'], 'all')).toEqual([{ label: 'y', value: 3 }, { label: 'x', value: 1 }]);
  });
  it('can count roots or unique trees instead of repeated splits', () => {
    expect(splitCounts(trees, [], 'roots')).toEqual([{ label: 'f1', value: 1 }, { label: 'f0', value: 1 }]);
    expect(splitCounts(trees, [], 'trees')).toEqual([{ label: 'f1', value: 2 }, { label: 'f0', value: 1 }]);
  });
});

it('samples the full range of row indices and handles empty and singleton data', () => {
  expect(sampleRows(0)).toEqual([]);
  expect(sampleRows(1)).toEqual([0]);
  expect(sampleRows(101, 5)).toEqual([0, 25, 50, 75, 100]);
  expect(sampleRows(10000)).toHaveLength(1500);
});

it('provides finite axis bounds for constant columns and skips missing values', () => {
  expect(extent([0, NaN, 0])).toEqual([-1, 1]);
  expect(extent([Infinity, -Infinity])).toEqual([0, 1]);
  expect(extent([1, 11])).toEqual([1 - .8, 11.8]);
});

it('uses the stored variance for the Gaussian density', () => {
  expect(gaussianDensity(3, 3, 4)).toBeCloseTo(.19947114);
  expect(gaussianDensity(1, 3, 4)).toBeCloseTo(gaussianDensity(5, 3, 4));
});
