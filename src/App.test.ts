import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import App from './App.tsx';
import { ModelLinkPage } from './components/ModelLinkPage.tsx';

afterEach(() => vi.unstubAllGlobals());

function firstRender(search: string) {
  vi.stubGlobal('window', { location: { search } });
  // Effects haven't run yet, so this catches a flash of the catalog before fetch starts.
  return renderToStaticMarkup(createElement(App));
}

it('starts on the loading page for a model link without exposing URL parameters', () => {
  const html = firstRender('?model=' + encodeURIComponent('https://example.org/forest.omle?token=private'));
  expect(html).toContain('role="progressbar"');
  expect(html).toContain('forest.omle');
  expect(html).not.toContain('private');
  expect(html).not.toContain('Models Catalog');
});

it('distinguishes a missing link from an explicitly empty model parameter', () => {
  expect(firstRender('?model=')).not.toContain('Models Catalog');
  const welcome = firstRender('?other=value');
  expect(welcome).toMatch(/<h2><a [^>]*>Models Catalog/);
  expect(welcome.match(/href="https:\/\/github\.com\/openmle\/omle-models"/g)).toHaveLength(1);
});

it('replaces progress with the failure and recovery actions', () => {
  const html = renderToStaticMarkup(createElement(ModelLinkPage, {
    url: 'https://example.org/forest.omle', error: 'Server returned HTTP 404',
    onRetry: vi.fn(), onBack: vi.fn(),
  }));
  expect(html).toContain('role="alert"');
  expect(html).toContain('Server returned HTTP 404');
  expect(html).toContain('Try again');
  expect(html).toContain('Back to welcome');
  expect(html).not.toContain('progressbar');
});
