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

it('opens Embedded data by default with collapsed groups, separate from the runtime report', () => {
  const html = overview({
    sample_inputs: { cases: [{}, {}] }, warmup: { cases: [{ repeat: 4 }] },
    verification: { cases: [{}] }, tensor_entries: [{ id: 'x' }],
  });
  expect(html).toContain('<details open=""><summary>Embedded data</summary>');
  const [model, data] = html.split('<nav aria-label="Embedded data">');
  expect(model).not.toContain('Tensors');
  const [groups, report] = data.split('</nav>');
  expect(groups).not.toContain('<details open');
  expect([...groups.matchAll(/<summary>([^<]+)<span class="overview-count">(\d+)<\/span>/g)]
    .map(match => match.slice(1))).toEqual([
    ['Samples', '2'], ['Warmup', '1'], ['Verification cases', '1'], ['Tensors', '1'],
  ]);
  expect(report).toContain('data-inspector-section="verification"');
  expect(report).toContain('1/1 passed');
});

it('hides empty groups and omits Embedded data entirely when no entries are present', () => {
  const empty = { sample_inputs: { cases: [] }, warmup: {}, tensor_entries: [] };
  expect(overview(empty)).not.toContain('Embedded data');
  const html = overview({ ...empty, tensor_entries: [{ id: 'weights' }] });
  expect(html).toContain('Embedded data');
  expect(html).toContain('Tensors');
  expect(html).not.toMatch(/Samples|Warmup|Verification cases/);
});
