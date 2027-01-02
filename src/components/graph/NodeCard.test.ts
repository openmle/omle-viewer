import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { buildGraphData } from './layout.ts';
import { NodeCard } from './NodeCard.tsx';

function renderCard(direction: 'TB' | 'LR', detail: 'full' | 'summary' | 'overview', collapsed = false) {
  const { nodes } = buildGraphData({
    nodes: [{ name: 'predict', outputs: [
      { name: 'scores', type: { dtype: 'FLOAT64', shape: [-1, 2] } },
      { name: 'label', type: { dtype: 'INT32', shape: [-1] } },
    ] }],
  }, null, new Set(collapsed ? ['node:predict'] : []), [], direction);
  const node = nodes.get('node:predict')!;
  const html = renderToStaticMarkup(createElement(NodeCard, {
    node, direction, detail, selected: false, hovered: false, breakpoint: false, dimmed: false,
    onClick: vi.fn(), onHover: vi.fn(), onLeave: vi.fn(), onToggleCollapse: vi.fn(),
  }));
  return { node, html };
}

it.each(['TB', 'LR'] as const)('shows every output name, type and shape in %s layout', direction => {
  for (const detail of ['full', 'summary'] as const) {
    const { html } = renderCard(direction, detail);
    for (const value of ['scores', 'F64[N×2]', 'label', 'I32[N]']) {
      expect(html).toContain('>' + value + '</text>');
    }
  }
  expect(renderCard(direction, 'full', true).html).not.toContain('>scores</text>');
  expect(renderCard(direction, 'overview').html).not.toContain('>scores</text>');
});

it('uses a shared bottom connector in top-down layout and separate right connectors in left-right', () => {
  const { node, html } = renderCard('TB', 'full');
  expect(html).toContain(`<circle cx="${node.x + node.w / 2}" cy="${node.y + node.h}"`);
  expect(html).not.toContain(`<circle cx="${node.x + node.w}"`);
  const lr = renderCard('LR', 'full');
  for (const port of lr.node.outPorts) {
    expect(lr.html).toContain(`<circle cx="${lr.node.x + lr.node.w}" cy="${lr.node.y + port.py}"`);
  }
});
