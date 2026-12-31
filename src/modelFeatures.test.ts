import { expect, test } from 'vitest';
import { featureSource, inputFeatureRows, modelFeatures } from './modelFeatures.ts';
import { indexModel } from './modelSearch.ts';
import type { OMLEModel } from '@openmle/omle';

const model: OMLEModel = {
  inputs: [
    { name: 'age', type: { dtype: 'INT32', shape: [-1] }, features: [{ measure_level: 'CONTINUOUS' }] },
    { name: 'left', type: { dtype: 'FLOAT64', shape: [-1, 2] },
      features: [{ range: { prefix: 'x', start: 1, end: 3, width: 2 } }] },
    { name: 'right', type: { dtype: 'FLOAT64', shape: [-1, 2] },
      features: [{ name: 'x01', description: 'Right channel' }, { name: 'x02' }] },
  ],
};

test('grouped features and input inspector use the same names and preserve parent indexes', () => {
  const features = modelFeatures(model);
  const groups = inputFeatureRows(features);
  expect(groups.get('age')).toEqual([
    { name: 'age', feature: { name: 'age', measure_level: 'CONTINUOUS' }, globalIndex: 0 },
  ]);
  const input = inputFeatureRows(features, 'left');
  expect(input.size).toBe(1);
  expect(input.get('left')).toEqual(groups.get('left'));
  expect(input.get('left')?.map(r => [r.name, r.globalIndex])).toEqual([['x01', 1], ['x02', 1]]);
});

test('duplicate search matches highlight only the feature under the chosen input', () => {
  const features = modelFeatures(model);
  const results = indexModel(model).filter(item => item.selection.id === 'x01');
  expect(results.map(r => featureSource(features, r.selection))).toEqual(['left', 'right']);
  expect(inputFeatureRows(features).get('right')?.[0].feature.description).toBe('Right channel');
});
