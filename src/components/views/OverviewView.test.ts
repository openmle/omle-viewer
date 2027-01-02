import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { OMLEModel } from '@openmle/omle';
import { OverviewView } from './OverviewView.tsx';

const state: { model: OMLEModel } = { model: {} };
vi.mock('../../App.tsx', () => ({
  useApp: () => ({ state, verification: { results: [{ status: 'pass' }], running: false } }),
}));

function overview(model: OMLEModel) {
  state.model = model;
  return renderToStaticMarkup(createElement(OverviewView, { visible: true }));
}

it('orders the Inspector sections and keeps stored cases separate from runtime results', () => {
  const html = overview({
    inputs: [{ name: 'X' }], targets: [{ name: 'y' }], outputs: [{ name: 'prediction' }], nodes: [{ name: 'predict' }],
    sample_inputs: { cases: [{}, {}] }, warmup: { cases: [{ repeat: 4 }] },
    verification: { cases: [{}] }, functions: [{ name: 'scale' }], tensor_entries: [{ id: 'x' }],
  });
  expect([...html.matchAll(/<details open=""><summary>([^<]+)<\/summary>/g)].map(m => m[1]))
    .toEqual(['Overview', 'Pipeline', 'Cases', 'Resources']);
  const sections = [...html.matchAll(/<nav aria-label="([^"]+)">(.*?)<\/nav>/g)];
  expect(sections.map(([, title, groups]) => {
    expect(groups).not.toContain('<details open');
    return [title, [...groups.matchAll(/<summary>([^<]+)<span class="overview-count">(\d+)<\/span>/g)]
      .map(match => match.slice(1))];
  })).toEqual([
    ['Pipeline', [['Inputs', '1'], ['Targets', '1'], ['Outputs', '1'], ['Nodes', '1']]],
    ['Cases', [['Verification', '1'], ['Warmup', '1'], ['Samples', '2']]],
    ['Resources', [['Functions', '1'], ['Tensors', '1']]],
  ]);
  const report = html.slice(html.lastIndexOf('</nav>'));
  expect(report).toContain('data-inspector-section="verification"');
  expect(report).toContain('1/1 passed');
});

it('hides empty groups and shows Cases and Resources independently', () => {
  const empty = { sample_inputs: { cases: [] }, warmup: {}, tensor_entries: [], functions: [] };
  expect(overview(empty)).not.toMatch(/Cases|Resources/);
  const samples = overview({ ...empty, sample_inputs: { cases: [{}] } });
  expect(samples).toContain('Cases');
  expect(samples).toContain('Samples');
  expect(samples).not.toMatch(/Warmup|Verification|Resources/);
  const tensors = overview({ ...empty, tensor_entries: [{ id: 'weights' }] });
  expect(tensors).toContain('Resources');
  expect(tensors).toContain('Tensors');
  expect(tensors).not.toMatch(/Cases|Functions/);
  const functions = overview({ ...empty, functions: [{ name: 'scale' }] });
  expect(functions).toContain('Resources');
  expect(functions).toContain('Functions');
  expect(functions).not.toMatch(/Cases|Tensors/);
});
