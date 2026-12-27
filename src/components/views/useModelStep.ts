import { useApp } from '../../App.tsx';
import { resolveScopedSteps } from '../graph/scopedSteps.ts';

// Inspect the result of this specific node, regardless of the playback cursor.
export function useModelStep() {
  const { state } = useApp();
  const view = state.navHistory[state.navCursor]?.view;
  if (!view || !('nodeName' in view)) return;
  return resolveScopedSteps(state.inferenceSteps, view.compositePath)?.find(s => s.nodeName === view.nodeName);
}
