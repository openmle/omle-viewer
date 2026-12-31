import { useMemo } from 'react';
import { useApp } from '../../App.tsx';
import { rowExplanation } from '../../modelExplanation.ts';
import { traceSize } from '../../transformations.ts';
import { findNodeAtPath } from '../graph/layout.ts';
import { resolveScopedSteps } from '../graph/scopedSteps.ts';

// Inspect this specific node, regardless of the playback cursor. Keep
// recorded tensors intact when adapting the explanation to a batch row.
export function useModelStep() {
  const { state } = useApp();
  const { model, debugSelection } = state;
  const view = state.navHistory[state.navCursor]?.view;
  const target = view && 'nodeName' in view ? view : undefined;
  const node = target && model && findNodeAtPath(model.nodes ?? [], target.compositePath, target.nodeName);
  const step = target && resolveScopedSteps(state.inferenceSteps, target.compositePath)?.find(s => s.nodeName === target.nodeName);
  const row = step && debugSelection && debugSelection.node === node && debugSelection.row < traceSize(step).captured
    ? debugSelection.row : 0;
  return useMemo(() => {
    if (!step || !node || !model) return;
    return { ...step, node, row, explain: rowExplanation(model, node, step, row) };
  }, [step, model, node, row]);
}
