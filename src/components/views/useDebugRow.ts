import { useMemo } from 'react';
import type { Node, StepSnapshot } from '@openmle/omle';
import { isolationTrace } from '../../anomalyDetection.ts';
import { traceSize } from '../../transformations.ts';
import { useApp } from '../../App.tsx';

// Node identity distinguishes repeated names inside different composites.
export function useDebugRow(node: Node, rows: number) {
  const { state: { debugSelection }, dispatch } = useApp();
  const selected = debugSelection?.node === node ? debugSelection : null;
  const row = selected && selected.row < rows ? selected.row : 0;
  const index = selected?.treeIndex ?? 0;
  const select = (treeIndex: number, nextRow = row) =>
    dispatch({ type: 'SELECT_DEBUG_ROW', selection: { node, treeIndex, row: nextRow } });
  return { rows, row, index, select, setRow: (next: number) => select(index, next) };
}

export function useDetectorTrace(node: Node, step?: StepSnapshot) {
  const { state: { model } } = useApp();
  const selection = useDebugRow(node, traceSize(step).captured);
  const { row } = selection;
  const trace = useMemo(() => step && node.anomaly_detection?.isolation_forest
    ? isolationTrace(node, model, step, row) : null, [node, model, step, row]);
  return { ...selection, trace };
}
