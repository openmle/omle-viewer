import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';
import type { StepSnapshot } from '@openmle/omle';
import { initialState, reducer, type AppState } from '../state.ts';
import { BottomPanel } from './BottomPanel.tsx';

let state: AppState;
beforeEach(() => {
  state = { ...initialState, model: {}, bottomTab: 'debug', inferenceOutputJson: '{"prediction":1}' };
});
vi.mock('../App.tsx', () => ({ useApp: () => ({ state }) }));

function renderPanel() {
  return renderToStaticMarkup(createElement(BottomPanel, { showInspector: () => {} }));
}

function step(name: string, children?: StepSnapshot[]): StepSnapshot {
  return {
    nodeName: name, nodeId: 'node:' + name, inputs: {}, warnings: [], durationMs: 0, children,
    outputs: { [name]: { dtype: 'FLOAT64', shape: [1], data: [2] } },
  };
}

it('keeps Debug labels accessible without reserving header rows', () => {
  const html = renderPanel();
  expect(html).toContain('aria-label="Input JSON"');
  expect(html).toContain('aria-label="Output JSON"');
  expect(html).not.toMatch(/>(Input|Output) JSON</);
  expect(html).toMatch(/>Reset<\/button><button [^>]*aria-label="Generate"/);
  const actions = html.split('class="sample-actions"')[1].split('class="sample-primary"')[0];
  expect(actions).toContain('aria-label="Copy Debug input JSON"');
  expect(actions).toContain('aria-label="Copy Debug output"');
  expect(actions).toContain('class="copy-caption">Copy input</span>');
  expect(actions).toContain('class="copy-caption">Copy output</span>');
});

it('still identifies a failed run in the output pane', () => {
  state = reducer(state, { type: 'INFERENCE_ERROR', message: 'Invalid input' });
  const html = renderPanel();
  expect(html).toContain('role="alert"');
  expect(html).toContain('>Run failed<');
  expect(html).toContain('Invalid input');
});

it('follows the playback cursor across composite boundaries and restores the full result on close', () => {
  const steps = [step('prep', [step('imputed'), step('scaled')]), step('scores')];
  state = reducer(state, { type: 'SET_INFERENCE_STEPS', steps });
  const output = () => renderPanel().split('aria-label="Output JSON"')[1].split('</pre>')[0];
  expect(output()).toContain('prep');
  expect(output()).not.toContain('prediction');
  state = reducer(state, { type: 'SET_INFERENCE_STEP_IDX', path: ['prep'], idx: 0 });
  expect(output()).toContain('imputed');
  state = reducer(state, { type: 'SET_INFERENCE_STEP_IDX', idx: 1 });
  state = reducer(state, { type: 'SET_SELECTION', selection: { kind: 'node', id: 'imputed', compositePath: ['prep'] } });
  expect(output()).toContain('scaled');
  state = reducer(state, { type: 'SET_INFERENCE_STEP_IDX', path: [], idx: 1 });
  expect(output()).toContain('scores');
  state = reducer(state, { type: 'SET_INFERENCE_STEPS', steps: null });
  expect(output()).toContain('prediction');
});

it('shows captured intermediate values alongside a later error and flags truncated output', () => {
  const first = step('features');
  first.outputs.features.shape = [1, 5000];
  state = reducer(state, { type: 'INFERENCE_ERROR', message: 'Missing prediction' });
  state = reducer(state, { type: 'SET_INFERENCE_STEPS', steps: [first] });
  const html = renderPanel();
  expect(html).toContain('Missing prediction');
  expect(html).toContain('Partial output');
  expect(html).toContain('features');
});
