import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { InputOutputView } from './InputOutputView.tsx';

it.each(['input', 'output'] as const)('opens %s on Summary with JSON only in the Raw tab', kind => {
  for (const internalName of [undefined, 'internal']) {
    const html = renderToStaticMarkup(createElement(InputOutputView, {
      kind, spec: { name: 'external' }, internalName,
    }));
    expect(html).toMatch(/<button [^>]*aria-pressed="true"[^>]*>Summary<\/button>/);
    expect(html).toMatch(/<button [^>]*aria-pressed="false"[^>]*>Raw<\/button>/);
    expect(html).toContain('Tensor type');
    if (internalName) expect(html).toContain('Internal name');
    expect(html).not.toContain('Expand all nodes');
  }
});

it.each([
  ['FLOAT64', 'F64'], ['INT64', 'I64'], ['STRING', 'STR'], ['BOOL', 'BOOL'],
] as const)('shows %s as %s in input and output summaries', (dtype, label) => {
  const spec = { name: 'column', type: { dtype, shape: [-1] } };
  for (const kind of ['input', 'output'] as const) {
    const html = renderToStaticMarkup(createElement(InputOutputView, { kind, spec }));
    expect(html).toContain('>' + label + '</span>');
  }
});

it.each(['NOMINAL', 'ORDINAL'] as const)('shows %s and its category count as separate badges', level => {
  const html = renderToStaticMarkup(createElement(InputOutputView, {
    kind: 'input', spec: { name: 'size' },
    features: [{ name: 'size', globalIndex: 0, feature: {
      measure_level: level, domain: { discrete: { values: ['S', 'M', 'L'].map(s => ({ value: { string_value: s } })) } },
    } }],
  }));
  expect(html).toContain('>' + level + '</span><span ');
  expect(html).toContain('title="3 categories">3</span>');
});
