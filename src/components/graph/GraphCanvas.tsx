// Main graph canvas: pan/zoom SVG with node cards, edges, mini-map, scope view, inference playback.

import { FONT } from '../typography.ts';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { modelFeatures } from '../../modelFeatures.ts';
import { useApp } from '../../App.tsx';
import type { Selection } from '../../state.ts';
import { ignoreShortcut, shortcuts, type Shortcut } from '../shortcuts.ts';
import {
  buildGraphData, computeLineage, DIM, graphView,
  type GNode,
} from './layout.ts';
import { resolveScopedSteps } from './scopedSteps.ts';
import { NodeCard } from './NodeCard.tsx';
import { EdgePath } from './EdgePath.tsx';
import { MiniMap } from './MiniMap.tsx';
import { ScopeView } from './ScopeView.tsx';
import { StepOverlay } from './StepOverlay.tsx';
import { useIsNarrow } from '../../useIsNarrow.ts';

interface ViewState { tx: number; ty: number; scale: number }

function zoomAround(view: ViewState, x: number, y: number, factor: number | 'actual'): ViewState {
  // Very large models can already be below the manual zoom floor after fitting.
  const minScale = Math.min(0.06, view.scale);
  const scale = factor === 'actual' ? 1 : Math.min(4, Math.max(minScale, view.scale * factor));
  const ratio = scale / view.scale;
  return { scale, tx: x - (x - view.tx) * ratio, ty: y - (y - view.ty) * ratio };
}

// Active pan drag
interface PanDrag { startX: number; startY: number; startTx: number; startTy: number; moved: boolean }

// Active node drag
interface NodeDrag {
  nodeId: string;
  startMX: number; startMY: number;   // mouse position in screen px
  startNX: number; startNY: number;   // node position in graph coords
  moved: boolean;
}

interface GraphCanvasProps {
  interactive: boolean;
  maximized: boolean;
  focusRequest: Selection | null;
}

export function GraphCanvas({ interactive, maximized, focusRequest }: GraphCanvasProps) {
  const { state, dispatch } = useApp();
  const isNarrow = useIsNarrow();
  const { model, validation, selection, inferenceSteps, inferenceStepIdx, navHistory, navCursor } = state;

  // Composite path is driven by the nav entry, not local state
  const currentView = navHistory[navCursor]?.view;
  // Memoised: a fresh [] each render would rebuild graphData (and every
  // callback below that reads the path) on every render.
  const compositePath = useMemo<string[]>(
    () => (currentView?.kind === 'composite' ? currentView.compositePath : []),
    [currentView],
  );
  // Stable key representing the current graph content (changes only when canvas changes)
  const compositeKey = compositePath.join('\0');

  const [view, setView] = useState<ViewState>({ tx: 40, ty: 40, scale: 1 });
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [showScope, setShowScope] = useState(false);
  const [direction, setDirection] = useState<'LR' | 'TB'>('LR');

  // Per-node position overrides set by manual drag
  const [nodePositions, setNodePositions] = useState<Map<string, { x: number; y: number }>>(new Map());

  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const panDrag = useRef<PanDrag | null>(null);
  const nodeDrag = useRef<NodeDrag | null>(null);
  const justDragged = useRef(false);
  // Keep a stable ref to view.scale for use inside mousemove
  const viewRef = useRef(view);
  viewRef.current = view;
  const prevNavCursorRef = useRef(navCursor);

  const graphData = useMemo(
    () => model ? buildGraphData(model, validation, collapsed, compositePath, direction) : null,

    [model, validation, collapsed, compositePath, direction],
  );

  // Reset manual positions only when the graph content changes (not detail-page navigation)
  useEffect(() => {
    setNodePositions(new Map());

  }, [model, compositeKey, direction]);

  // When navigating backward from a composite view, restore selection to the composite node
  useEffect(() => {
    const prevCursor = prevNavCursorRef.current;
    prevNavCursorRef.current = navCursor;
    if (navCursor >= prevCursor) return;

    const fromEntry = navHistory[prevCursor];
    if (fromEntry?.view.kind !== 'composite') return;

    const fromPath = fromEntry.view.compositePath;
    const newView = navHistory[navCursor]?.view ?? { kind: 'top_graph' as const };
    const newPath = newView.kind === 'composite' ? newView.compositePath : [];

    if (fromPath.length > newPath.length) {
      const nodeName = fromPath[newPath.length];
      dispatch({ type: 'SET_SELECTION', selection: {
        kind: 'node', id: nodeName,
        ...(newPath.length > 0 ? { compositePath: newPath } : {}),
      } });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navCursor]);

  // Nodes with manual position overrides applied — used for both NodeCard and EdgePath
  const displayNodes = useMemo<Map<string, GNode>>(() => {
    if (!graphData) return new Map();
    if (nodePositions.size === 0) return graphData.nodes;
    const m = new Map(graphData.nodes);
    for (const [id, pos] of nodePositions) {
      const n = m.get(id);
      if (n) m.set(id, { ...n, x: pos.x, y: pos.y });
    }
    return m;
  }, [graphData, nodePositions]);

  // Derive graph-node id from selection
  const featureSourceInputId = (() => {
    if (selection?.kind !== 'feature' || !model) return null;
    const all = modelFeatures(model);
    const entry = selection.index !== undefined
      ? all[selection.index]
      : all.find((f, i) => (f.feature.name ?? String(i)) === selection.id);
    return entry ? `input:${entry.source}` : null;
  })();

  const selectedNodeId = !selection || (selection.compositePath ?? []).join('\0') !== compositeKey ? null
    : selection.kind === 'node' ? `node:${selection.id}`
    : selection.kind === 'input' ? `input:${selection.id}`
    : selection.kind === 'output' ? `output:${selection.id}`
    : selection.kind === 'feature' ? featureSourceInputId
    : null;

  const lineage = useMemo(
    () => selectedNodeId && graphData && graphData.nodes.has(selectedNodeId)
      ? computeLineage(selectedNodeId, graphData.edges)
      : null,
    [selectedNodeId, graphData],
  );

  // ── Inference playback ──────────────────────────────────────────────────────

  const [isPlaying, setIsPlaying] = useState(false);
  const playIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Steps for the scope currently on screen — see resolveScopedSteps().
  const scopedSteps = useMemo(
    () => resolveScopedSteps(inferenceSteps, compositePath),
  // eslint-disable-next-line react-hooks/exhaustive-deps
    [inferenceSteps, compositeKey]);

  // The step index is shared across scopes, so entering a shorter scope can
  // leave it past the end. Clamp rather than blank the playback out.
  const scopedIdx = scopedSteps
    ? Math.min(inferenceStepIdx, scopedSteps.length - 1)
    : -1;

  // Stop playback when steps are cleared
  useEffect(() => {
    if (!inferenceSteps) { setIsPlaying(false); }
  }, [inferenceSteps]);

  // Move playback to a step and point the inspector at that step's node, so
  // the right panel shows the Execution tab of whatever just ran. Called by
  // playback actions and when a run finishes (below).
  const goToStep = useCallback((idx: number) => {
    dispatch({ type: 'SET_INFERENCE_STEP_IDX', idx });
    const step = scopedSteps?.[idx];
    if (!step?.nodeId.startsWith('node:')) return;
    dispatch({ type: 'SET_STEP_SELECTION', selection: {
      kind: 'node', id: step.nodeId.slice('node:'.length),
      ...(compositePath.length > 0 ? { compositePath } : {}),
    } });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopedSteps, compositeKey, dispatch]);

  // A finished run selects step 0's node, so the right panel opens on its
  // Execution tab. Keyed on the steps array only: entering a composite scope
  // changes scopedSteps but must not re-select.
  useEffect(() => {
    if (inferenceSteps && scopedSteps && scopedSteps.length > 0) goToStep(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inferenceSteps]);

  // Keep a ref so the interval callback always sees the latest step index
  const stepIdxRef = useRef(inferenceStepIdx);
  stepIdxRef.current = inferenceStepIdx;

  // Auto-advance
  useEffect(() => {
    if (!isPlaying || !scopedSteps) return;
    playIntervalRef.current = setInterval(() => {
      const next = stepIdxRef.current + 1;
      if (next >= scopedSteps.length) {
        setIsPlaying(false);
        goToStep(scopedSteps.length - 1);
      } else {
        goToStep(next);
      }
    }, 700);
    return () => { if (playIntervalRef.current) clearInterval(playIntervalRef.current); };
  }, [isPlaying, scopedSteps, goToStep]);

  // Scroll the active node into rough center when step changes
  useEffect(() => {
    if (scopedIdx < 0 || !scopedSteps || !containerRef.current) return;
    const step = scopedSteps[scopedIdx];
    const node = displayNodes.get(step.nodeId);
    if (!node) return;
    const cw = containerRef.current.clientWidth;
    const ch = containerRef.current.clientHeight;
    const nodeCX = node.x + node.w / 2;
    const nodeCY = node.y + node.h / 2;
    setView(v => {
      const screenX = nodeCX * v.scale + v.tx;
      const screenY = nodeCY * v.scale + v.ty;
      const marginX = cw * 0.3;
      const marginY = ch * 0.3;
      if (screenX < marginX || screenX > cw - marginX || screenY < marginY || screenY > ch - marginY) {
        return { ...v, tx: cw / 2 - nodeCX * v.scale, ty: ch / 2 - nodeCY * v.scale };
      }
      return v;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inferenceStepIdx]);

  // Which nodes in this scope have been executed so far (steps 0..scopedIdx)
  const executedNodeIds = useMemo<Set<string>>(() => {
    if (!scopedSteps || scopedIdx < 0) return new Set();
    const s = new Set<string>();
    for (let i = 0; i <= scopedIdx; i++) s.add(scopedSteps[i].nodeId);
    return s;
  }, [scopedSteps, scopedIdx]);

  const activeStep = scopedSteps && scopedIdx >= 0 ? scopedSteps[scopedIdx] : null;
  const activeNodeId = activeStep?.nodeId ?? null;

  // Edges that carry data for the current step (inputs to active node + outputs from it)
  const activeEdgeIds = useMemo<Set<string>>(() => {
    if (!activeNodeId || !graphData) return new Set();
    const s = new Set<string>();
    for (const e of graphData.edges) {
      if (e.toId === activeNodeId || e.fromId === activeNodeId) s.add(e.id);
    }
    return s;
  }, [activeNodeId, graphData]);

  const handleFitView = useCallback(() => {
    if (!graphData || !containerRef.current) return;
    const { clientWidth, clientHeight } = containerRef.current;
    setView(graphView(graphData.bbox, clientWidth, clientHeight));
  }, [graphData]);

  // Fit before paint on graph changes. Collapsing a card also rebuilds
  // graphData, but should preserve the user's pan and zoom.
  useLayoutEffect(() => {
    handleFitView();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, compositeKey, direction, maximized]);

  const selectedNode = selectedNodeId ? displayNodes.get(selectedNodeId) : undefined;
  const zoomToSelection = useCallback(() => {
    if (!selectedNode || !containerRef.current) return;
    const { clientWidth, clientHeight } = containerRef.current;
    const { x, y, w, h } = selectedNode;
    // Keep long feature lists readable by starting at their header.
    const scale = Math.min(1.25, Math.max(1, clientWidth - 32) / w);
    setView({
      scale,
      tx: (clientWidth - w * scale) / 2 - x * scale,
      ty: Math.max(16, (clientHeight - h * scale) / 2) - y * scale,
    });
  }, [selectedNode]);

  useLayoutEffect(() => {
    if (!focusRequest || focusRequest !== selection) return;
    setIsPlaying(false);
    setShowScope(false);
    zoomToSelection();
  // Only a new search result should move the camera, never an ordinary selection or drag.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest]);

  // After a manual pan or zoom, an outline selection can be off-screen.
  useEffect(() => {
    if (!selectedNodeId || activeStep || !containerRef.current) return;
    const node = displayNodes.get(selectedNodeId);
    if (!node) return;
    const { clientWidth, clientHeight } = containerRef.current;
    setView(v => {
      const x = node.x * v.scale + v.tx;
      const y = node.y * v.scale + v.ty;
      const w = node.w * v.scale;
      const h = node.h * v.scale;
      if (x >= 0 && x + w <= clientWidth && y >= 0 && y + Math.min(h, DIM.NODE_HEADER_H * v.scale) <= clientHeight) return v;
      return {
        ...v,
        tx: (clientWidth - w) / 2 - node.x * v.scale,
        ty: Math.max(16, (clientHeight - h) / 2) - node.y * v.scale,
      };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedNodeId]);

  // ── Input handlers ──────────────────────────────────────────────────────────

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.ctrlKey ? e.deltaY * 0.01 : e.deltaY * 0.001;
      const factor = Math.exp(-delta);
      const rect = el.getBoundingClientRect();
      setView(v => zoomAround(v, e.clientX - rect.left, e.clientY - rect.top, factor));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const handlePointerDown = useCallback((e: React.PointerEvent<SVGSVGElement>) => {
    if (!e.isPrimary) return;
    e.currentTarget.focus({ preventScroll: true });
    // On touch screens a swipe anywhere pans the graph.
    const nodeEl = (e.target as Element).closest('[data-node]') as Element | null;
    if (nodeEl && e.pointerType !== 'touch') {
      const nodeId = nodeEl.getAttribute('data-node');
      if (!nodeId) return;
      const node = displayNodes.get(nodeId);
      if (!node) return;
      nodeDrag.current = {
        nodeId,
        startMX: e.clientX,
        startMY: e.clientY,
        startNX: node.x,
        startNY: node.y,
        moved: false,
      };
      e.preventDefault();
      return;
    }
    // Background pan
    const v = viewRef.current;
    panDrag.current = { startX: e.clientX, startY: e.clientY, startTx: v.tx, startTy: v.ty, moved: false };
    e.preventDefault();
  }, [displayNodes]);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (!e.isPrimary) return;
    if (nodeDrag.current) {
      const d = nodeDrag.current;
      const scale = viewRef.current.scale;
      const dx = (e.clientX - d.startMX) / scale;
      const dy = (e.clientY - d.startMY) / scale;
      if (!d.moved && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) {
        d.moved = true;
      }
      if (d.moved) {
        setNodePositions(prev => {
          const next = new Map(prev);
          next.set(d.nodeId, { x: d.startNX + dx, y: d.startNY + dy });
          return next;
        });
      }
      return;
    }
    if (panDrag.current) {
      const d = panDrag.current;
      if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) <= 3) return;
      d.moved = true;
      setView(v => ({ ...v, tx: d.startTx + (e.clientX - d.startX), ty: d.startTy + (e.clientY - d.startY) }));
    }
  }, []);

  const handlePointerUp = useCallback(() => {
    if (nodeDrag.current?.moved || panDrag.current?.moved) {
      justDragged.current = true;
      // Clear on next tick so the click event (which fires after mouseup) can check it
      setTimeout(() => { justDragged.current = false; }, 0);
    }
    nodeDrag.current = null;
    panDrag.current = null;
  }, []);

  // ── Node interaction ────────────────────────────────────────────────────────

  const clearSelection = useCallback(() => {
    if (selection && selection.kind !== 'overview') {
      dispatch({ type: 'SET_SELECTION', selection: null });
    }
  }, [selection, dispatch]);

  const handleNodeClick = useCallback((node: GNode) => {
    if (justDragged.current) return;
    if (node.kind === 'input') {
      if (compositePath.length > 0) {
        dispatch({ type: 'SET_SELECTION', selection: { kind: 'input', id: node.id.replace(/^input:/, ''), compositePath } });
      } else {
        dispatch({ type: 'SET_SELECTION', selection: { kind: 'input', id: node.label } });
      }
    } else if (node.kind === 'output') {
      if (compositePath.length > 0) {
        // Use the internal name so selectedNodeId matches the graph node id for lineage
        const internalName = node.id.replace(/^output:/, '');
        dispatch({ type: 'SET_SELECTION', selection: { kind: 'output', id: internalName, compositePath } });
      } else {
        dispatch({ type: 'SET_SELECTION', selection: { kind: 'output', id: node.label } });
      }
    } else if (node.modelNode) {
      dispatch({ type: 'SET_SELECTION', selection: {
        kind: 'node', id: node.modelNode.name,
        ...(compositePath.length > 0 ? { compositePath } : {}),
      } });
    }
  }, [dispatch, compositePath]);

  const handleEnterComposite = useCallback((nodeId: string) => {
    const name = nodeId.replace(/^node:/, '');
    const newPath = [...compositePath, name];
    dispatch({ type: 'NAV_PUSH', entry: { view: { kind: 'composite', compositePath: newPath }, label: `Composite: ${name}` } });
  }, [compositePath, dispatch]);

  const handleDblClick = useCallback((e: React.MouseEvent<SVGSVGElement>) => {
    if (justDragged.current) return;
    const nodeEl = (e.target as Element).closest('[data-node]') as Element | null;
    if (!nodeEl) return;
    const nodeId = nodeEl.getAttribute('data-node');
    if (!nodeId) return;
    const gnode = displayNodes.get(nodeId);
    const node = gnode?.modelNode;
    if (!node) return;

    if (node.composite) {
      handleEnterComposite(nodeId);
    } else if (node.tree_ensemble) {
      dispatch({ type: 'NAV_PUSH', entry: { view: { kind: 'tree_ensemble', nodeName: node.name }, label: `TreeEnsemble: ${node.name}` } });
    } else if (node.tree) {
      dispatch({ type: 'NAV_PUSH', entry: { view: { kind: 'tree', ensembleName: node.name, treeIndex: 0 }, label: `Tree: ${node.name}` } });
    } else if (node.clustering) {
      dispatch({ type: 'NAV_PUSH', entry: { view: { kind: 'clustering', nodeName: node.name }, label: `Clustering: ${node.name}` } });
    } else if (node.linear) {
      dispatch({ type: 'NAV_PUSH', entry: { view: { kind: 'linear', nodeName: node.name }, label: `Linear: ${node.name}` } });
    } else if (node.naive_bayes) {
      dispatch({ type: 'NAV_PUSH', entry: { view: { kind: 'naive_bayes', nodeName: node.name }, label: `NaiveBayes: ${node.name}` } });
    } else if (node.svm) {
      dispatch({ type: 'NAV_PUSH', entry: { view: { kind: 'svm', nodeName: node.name }, label: `SVM: ${node.name}` } });
    } else if (node.neural_network) {
      dispatch({ type: 'NAV_PUSH', entry: { view: { kind: 'neural_network', nodeName: node.name }, label: `NeuralNetwork: ${node.name}` } });
    } else if (node.op === 'KNN') {
      dispatch({ type: 'NAV_PUSH', entry: { view: { kind: 'knn', nodeName: node.name }, label: `KNN: ${node.name}` } });
    }
  }, [displayNodes, handleEnterComposite, dispatch]);

  const handleToggleCollapse = useCallback((nodeId: string) => {
    setCollapsed(prev => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId); else next.add(nodeId);
      return next;
    });
  }, []);

  const handleMiniMapNavigate = useCallback((gx: number, gy: number) => {
    if (!containerRef.current) return;
    const cw = containerRef.current.clientWidth;
    const ch = containerRef.current.clientHeight;
    setView(v => ({ ...v, tx: cw / 2 - gx * v.scale, ty: ch / 2 - gy * v.scale }));
  }, []);

  const zoom = useCallback((factor: number | 'actual') => {
    if (!containerRef.current) return;
    const cx = containerRef.current.clientWidth / 2;
    const cy = containerRef.current.clientHeight / 2;
    setView(v => zoomAround(v, cx, cy, factor));
  }, []);

  const togglePlayback = useCallback(() => {
    if (!scopedSteps?.length) return;
    if (!isPlaying) goToStep(scopedIdx >= scopedSteps.length - 1 ? 0 : scopedIdx);
    setIsPlaying(!isPlaying);
  }, [goToStep, isPlaying, scopedIdx, scopedSteps]);

  const stepBy = useCallback((offset: number) => {
    if (!scopedSteps?.length) return;
    setIsPlaying(false);
    goToStep(Math.max(0, Math.min(scopedSteps.length - 1, scopedIdx + offset)));
  }, [goToStep, scopedSteps, scopedIdx]);

  useEffect(() => {
    if (!interactive) return;
    const onKey = (e: KeyboardEvent) => {
      if (ignoreShortcut(e) || e.ctrlKey || e.metaKey || (e.shiftKey && e.key !== '+')) return;
      switch (e.key.toLowerCase()) {
        case 'escape': clearSelection(); break;
        case 'f': handleFitView(); break;
        case 'z': zoomToSelection(); break;
        case '1': zoom('actual'); break;
        case '+': case '=': zoom(1.2); break;
        case '-': zoom(1 / 1.2); break;
        case ' ':
          if (!scopedSteps?.length || (e.target instanceof Element && e.target.closest('button, [role="button"]'))) return;
          if (!e.repeat) togglePlayback();
          break;
        case 'arrowleft': case 'arrowright':
          if (!scopedSteps?.length) return;
          stepBy(e.key === 'ArrowLeft' ? -1 : 1);
          break;
        default: return;
      }
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [interactive, clearSelection, handleFitView, zoomToSelection, zoom, scopedSteps, togglePlayback, stepBy]);

  if (!model || !graphData) return null;

  const isNodeDragging = Boolean(nodeDrag.current?.moved);
  const isPanDragging = Boolean(panDrag.current);
  const cursor = isNodeDragging ? 'grabbing' : isPanDragging ? 'grabbing' : 'grab';

  const nodes = [...displayNodes.values()];

  return (
    <div ref={containerRef} style={styles.root}>
      {/* Toolbar */}
      <div style={styles.toolbar}>
        <ToolBtn label="+" title={shortcuts.zoomIn} onClick={() => zoom(1.2)} />
        <ToolBtn label="−" title={shortcuts.zoomOut} onClick={() => zoom(1 / 1.2)} />
        <ToolBtn label="⊡" title={shortcuts.fit} onClick={handleFitView} />
        <ToolBtn label="◎" title={shortcuts.selection} disabled={!selectedNode} onClick={zoomToSelection} />
        <ToolBtn label="⊞" title="Scope view" active={showScope} onClick={() => setShowScope(s => !s)} />
        <ToolBtn label={direction === 'LR' ? '↕' : '↔'} title={direction === 'LR' ? 'Switch to top-down layout' : 'Switch to left-right layout'} onClick={() => setDirection(d => d === 'LR' ? 'TB' : 'LR')} />
      </div>

      {/* SVG canvas */}
      <svg
        ref={svgRef}
        tabIndex={-1}
        aria-label="Model graph"
        className={lineage && !activeStep ? 'graph-lineage' : undefined}
        data-zoomed-out={view.scale < 1 || undefined}
        style={{ ...styles.svg, cursor, touchAction: 'pinch-zoom' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onClick={e => {
          if (e.target === e.currentTarget && !justDragged.current) clearSelection();
        }}
        onDoubleClick={handleDblClick}
      >
        <g transform={`translate(${view.tx},${view.ty}) scale(${view.scale})`}>
          {/* Edges */}
          {graphData.edges.map(edge => {
            const isActiveEdge = activeNodeId ? activeEdgeIds.has(edge.id) : false;
            const isInputEdge = activeNodeId ? edge.toId === activeNodeId : false;
            const isOutputEdge = activeNodeId ? edge.fromId === activeNodeId : false;
            const isCompletedEdge = !activeNodeId && executedNodeIds.has(edge.fromId);
            return (
              <EdgePath
                key={edge.id}
                edge={edge}
                nodes={displayNodes}
                direction={direction}
                hovered={hoveredEdgeId === edge.id}
                adjacent={edge.fromId === hoveredNodeId || edge.toId === hoveredNodeId}
                selected={
                  isActiveEdge ||
                  (lineage ? (lineage.upEdgeIds.has(edge.id) || lineage.downEdgeIds.has(edge.id)) : false)
                }
                dimmed={
                  activeNodeId
                    ? !isActiveEdge
                    : (compositePath.length === 0 && !!lineage && !lineage.upEdgeIds.has(edge.id) && !lineage.downEdgeIds.has(edge.id))
                }
                inferenceRole={isInputEdge ? 'input' : isOutputEdge ? 'output' : isCompletedEdge ? 'done' : undefined}
                onHover={id => setHoveredEdgeId(id)}
                onLeave={() => setHoveredEdgeId(null)}
              />
            );
          })}

          {/* Nodes */}
          {nodes.map(node => {
            const isActive = node.id === activeNodeId;
            const isDone = !isActive && executedNodeIds.has(node.id);
            const isPending = !!activeNodeId && !isActive && !isDone;
            return (
              <NodeCard
                key={node.id}
                node={node}
                direction={direction}
                selected={node.id === selectedNodeId}
                dimmed={
                  (isPending && node.id !== selectedNodeId) ||
                  (compositePath.length === 0 && !!lineage && !activeNodeId &&
                    !lineage.upstream.has(node.id) &&
                    !lineage.downstream.has(node.id) &&
                    node.id !== selectedNodeId)
                }
                inferenceState={isActive ? 'active' : isDone ? 'done' : undefined}
                hovered={hoveredNodeId === node.id}
                onHover={id => setHoveredNodeId(id)}
                onLeave={() => setHoveredNodeId(null)}
                onClick={() => handleNodeClick(node)}
                onEnterComposite={node.isComposite ? () => handleEnterComposite(node.id) : undefined}
                onToggleCollapse={() => handleToggleCollapse(node.id)}
              />
            );
          })}

          {/* Step value card — narrow layout only. On wide layouts the right
              panel follows the step and its Execution tab shows every value;
              on narrow ones that panel is a closed drawer, so this card is the
              only place the values appear. */}
          {isNarrow && activeStep && activeNodeId && (() => {
            const node = displayNodes.get(activeNodeId);
            return node ? (
              <StepOverlay
                step={activeStep}
                node={node}
                canvasW={(containerRef.current?.clientWidth ?? 800) / view.scale}
                canvasH={(containerRef.current?.clientHeight ?? 600) / view.scale}
              />
            ) : null;
          })()}
        </g>
      </svg>

      <MiniMap
        compact={isNarrow}
        nodes={displayNodes}
        edges={graphData.edges}
        bbox={graphData.bbox}
        viewport={view}
        containerRef={containerRef}
        onNavigate={handleMiniMapNavigate}
      />

      {showScope && (
        <ScopeView
          steps={graphData.scopeSteps}
          selectedNodeId={selectedNodeId}
          onSelectNode={nodeId => {
            if (!nodeId) return;
            dispatch({ type: 'SET_SELECTION', selection: { kind: 'node', id: nodeId.replace(/^node:/, ''), compositePath } });
          }}
        />
      )}

      {/* Inference playback bar — scoped to the composite currently open */}
      {scopedSteps && scopedSteps.length > 0 && (
        <PlaybackBar
          steps={scopedSteps}
          stepIdx={scopedIdx}
          isPlaying={isPlaying}
          onToggle={togglePlayback}
          onFirst={() => { setIsPlaying(false); goToStep(0); }}
          onLast={() => { setIsPlaying(false); goToStep(scopedSteps.length - 1); }}
          onPrev={() => stepBy(-1)}
          onNext={() => stepBy(1)}
          onClose={() => { setIsPlaying(false); dispatch({ type: 'SET_INFERENCE_STEPS', steps: null }); }}
        />
      )}

      {/* Scale indicator */}
      <button style={styles.scaleIndicator} {...shortcuts.actual.props} onClick={() => zoom('actual')}>
        {Math.round(view.scale * 100)}%
      </button>
    </div>
  );
}

// ── Playback bar ──────────────────────────────────────────────────────────────

interface PlaybackBarProps {
  steps: import('@openmle/omle').StepSnapshot[];
  stepIdx: number;
  isPlaying: boolean;
  onToggle: () => void;
  onFirst: () => void; onLast: () => void;
  onPrev: () => void; onNext: () => void;
  onClose: () => void;
}

function PlaybackBar({ steps, stepIdx, isPlaying, onToggle, onFirst, onLast, onPrev, onNext, onClose }: PlaybackBarProps) {
  const step = steps[stepIdx];
  const pct = steps.length > 1 ? (stepIdx / (steps.length - 1)) * 100 : 0;
  const hasWarn = step?.warnings.length > 0;

  return (
    <div style={pbStyles.root}>
      <div style={pbStyles.inner}>
        {/* Controls */}
        <button style={pbStyles.btn} onClick={onFirst} title="First step">⏮</button>
        <button style={pbStyles.btn} onClick={onPrev} {...shortcuts.previous.props}>⏪</button>
        <button style={{ ...pbStyles.btn, ...pbStyles.btnPlay }} {...(isPlaying ? shortcuts.pause : shortcuts.play).props} onClick={onToggle}>
          {isPlaying ? '⏸' : '▶'}
        </button>
        <button style={pbStyles.btn} onClick={onNext} {...shortcuts.next.props}>⏩</button>
        <button style={pbStyles.btn} onClick={onLast} title="Last step">⏭</button>

        {/* Progress track */}
        <div style={pbStyles.track}>
          <div style={{ ...pbStyles.fill, width: `${pct}%` }} />
          {/* Step markers */}
          {steps.map((s, i) => (
            <div
              key={i}
              style={{
                ...pbStyles.marker,
                left: `${steps.length > 1 ? (i / (steps.length - 1)) * 100 : 0}%`,
                background: s.warnings.length > 0 ? 'var(--t-warn)' : i <= stepIdx ? 'var(--t-accent)' : 'var(--t-faint)',
              }}
              title={s.nodeName}
            />
          ))}
        </div>

        {/* Step label */}
        <span style={pbStyles.label}>
          {stepIdx + 1} / {steps.length}
          {step && (
            <span
              style={{ ...pbStyles.nodeName, ...(hasWarn ? pbStyles.nodeNameWarn : {}) }}
              title={step.nodeName}
            >
              {step.nodeName}
            </span>
          )}
          {hasWarn && <span style={pbStyles.warnBadge}>⚠ {step.warnings.length}</span>}
        </span>

        <button style={pbStyles.closeBtn} onClick={onClose} title="Close playback">✕</button>
      </div>
    </div>
  );
}

const pbStyles: Record<string, React.CSSProperties> = {
  root: {
    position: 'absolute', bottom: 28, left: '50%', transform: 'translateX(-50%)',
    // Width is fixed rather than content-driven. The bar is centred, so a
    // longer node name in the label widened it and slid the controls sideways
    // — moving Next out from under the pointer between clicks.
    zIndex: 20, width: 560, maxWidth: '90%',
  },
  inner: {
    display: 'flex', alignItems: 'center', gap: 6,
    background: 'var(--t-bg)', border: '1px solid var(--t-trim)',
    borderRadius: 10, padding: '6px 12px',
    boxShadow: '0 4px 20px var(--t-node-shadow)',
  },
  btn: {
    background: 'none', border: 'none', cursor: 'pointer',
    color: 'var(--t-accent)', fontSize: 13, padding: '2px 4px', borderRadius: 4,
    // Never squeezed: on a phone the bar gives up label and track width first,
    // so the controls stay the same size and in the same place.
    flexShrink: 0,
  },
  btnPlay: { color: 'var(--t-accent2)', fontSize: 15 },
  track: {
    flex: 1, height: 4, background: 'var(--t-surface)', borderRadius: 2,
    position: 'relative', cursor: 'pointer', minWidth: 80,
  },
  fill: { height: '100%', background: 'var(--t-accent)', borderRadius: 2, transition: 'width 0.3s' },
  marker: {
    position: 'absolute', top: '50%', transform: 'translate(-50%, -50%)',
    width: 6, height: 6, borderRadius: '50%', transition: 'background 0.2s',
  },
  label: {
    fontSize: FONT.small, color: 'var(--t-text4)', whiteSpace: 'nowrap',
    display: 'flex', alignItems: 'center', gap: 6,
    // Fixed basis, shrinkable only when the bar itself is narrower than its
    // content (a phone): the step counter and the track keep their places as
    // the name changes, and a long name ellipsises instead of pushing.
    flex: '0 1 240px', overflow: 'hidden',
  },
  nodeName: {
    color: 'var(--t-accent)', fontFamily: 'monospace', fontSize: FONT.small,
    overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0,
  },
  nodeNameWarn: { color: 'var(--t-warn)' },
  warnBadge: { fontSize: FONT.caption, color: 'var(--t-warn)', background: 'var(--t-warn-bg)', border: '1px solid var(--t-node-warn-b)', borderRadius: 8, padding: '1px 5px', flexShrink: 0 },
  closeBtn: { background: 'none', border: 'none', cursor: 'pointer', color: 'var(--t-muted)', fontSize: 12, padding: '0 2px', flexShrink: 0 },
};

function ToolBtn({ label, title, active, disabled, onClick }: { label: string; title: string | Shortcut; active?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      style={{ ...btnStyles.base, ...(active ? btnStyles.active : {}), ...(disabled ? { opacity: 0.4, cursor: 'default' } : {}) }}
      {...(typeof title === 'string' ? { title, 'aria-label': title } : title.props)}
      disabled={disabled}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    position: 'relative',
    width: '100%',
    height: '100%',
    overflow: 'hidden',
    background: 'var(--t-canvas)',
  },
  svg: {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
  },
  toolbar: {
    position: 'absolute',
    top: 10,
    left: 10,
    zIndex: 10,
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
    maxHeight: 'calc(100% - 48px)',
    overflowY: 'auto',
    background: 'var(--t-surface)',
    border: '1px solid var(--t-frame)',
    borderRadius: 8,
    padding: 4,
    boxShadow: '0 2px 8px var(--t-node-shadow)',
  },
  scaleIndicator: {
    border: '1px solid var(--t-frame)',
    borderRadius: 5,
    background: 'var(--t-surface)',
    padding: '3px 6px',
    cursor: 'pointer',
    position: 'absolute',
    bottom: 12,
    left: 12,
    fontSize: FONT.small,
    color: 'var(--t-text3)',
    fontFamily: 'monospace',
    zIndex: 10,
  },
};

const btnStyles: Record<string, React.CSSProperties> = {
  base: {
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    color: 'var(--t-text4)',
    fontSize: 14,
    width: 28,
    flexShrink: 0,
    height: 28,
    borderRadius: 5,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'color 0.1s, background 0.1s',
  },
  active: {
    background: 'var(--t-hover)',
    color: 'var(--t-accent)',
  },
};
