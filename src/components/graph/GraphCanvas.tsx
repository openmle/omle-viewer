// Main graph canvas: pan/zoom SVG with node cards, edges, mini-map, scope view, inference playback.

import { LineagePanel, ProfilePanel } from './AnalysisPanel.tsx';
import { buildFeatureIndex, sameScope, sourceColumns, traceFeature, type FeatureChoice } from './featureLineage.ts';
import { executionProfile } from './profile.ts';
import { debugColumns, debugInputs } from '../../debugTrace.ts';
import { modelEntry } from '../../modelViewer.ts';
import { NodeActions, focusLabels } from './NodeActions.tsx';
import { PlaybackBar } from './PlaybackBar.tsx';
import { FONT } from '../typography.ts';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { featureSource, modelFeatures } from '../../modelFeatures.ts';
import { useApp } from '../../App.tsx';
import type { Selection } from '../../state.ts';
import { ignoreShortcut, shortcuts, type Shortcut } from '../shortcuts.ts';
import {
  buildGraphData, computeLineage, DIM, graphView, stepLabelPosition,
  type GNode, focusGraph, type GraphFocus,
} from './layout.ts';
import { breakpointId, playbackTimeline, resolveScopedSteps, resultStep, type PlaybackStep } from './scopedSteps.ts';
import { ExecutionDetails } from '../views/NodeView.tsx';
import './StepResults.css';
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
  focusRequest: { selection: Selection; traceSlot?: number } | null;
}

export function GraphCanvas({ interactive, maximized, focusRequest }: GraphCanvasProps) {
  const { state, dispatch } = useApp();
  const isNarrow = useIsNarrow();
  const { model, validation, selection, inferenceSteps, inferenceStepIdx, navHistory, navCursor, graphDirection: direction } = state;

  // Composite path is driven by the nav entry, not local state
  const currentView = navHistory[navCursor]?.view;
  // Memoised: a fresh [] each render would rebuild graphData (and every
  // callback below that reads the path) on every render.
  const compositePath = useMemo<string[]>(
    () => (currentView && 'compositePath' in currentView ? currentView.compositePath : []),
    [currentView],
  );
  // Stable key representing the current graph content (changes only when canvas changes)
  const compositeKey = compositePath.join('\0');

  const [view, setView] = useState<ViewState>({ tx: 40, ty: 40, scale: 1 });
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [resultsHidden, setResultsHidden] = useState(!maximized);
  const [analysis, setAnalysis] = useState<'profile' | FeatureChoice | null>(null);
  const [showScope, setShowScope] = useState(false);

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

  const [focus, setFocus] = useState<GraphFocus | null>(null);
  const [menu, setMenu] = useState<{ node: GNode; x: number; y: number } | null>(null);
  const [breakpoints, setBreakpoints] = useState(() => new Set<string>());
  const breakpointKey = useCallback((id: string) => breakpointId(compositePath, id), [compositePath]);
  const hasBreakpoint = useCallback((id: string) => breakpoints.has(breakpointKey(id)), [breakpointKey, breakpoints]);
  useEffect(() => { setBreakpoints(new Set()); }, [model]);
  useEffect(() => { setFocus(null); setMenu(null); }, [model, compositeKey]);

  const fullGraph = useMemo(
    () => model ? buildGraphData(model, validation, collapsed, compositePath, direction) : null,

    [model, validation, collapsed, compositePath, direction],
  );

  const graphData = useMemo(() => focus && fullGraph ? focusGraph(fullGraph, focus, direction) : fullGraph,
    [fullGraph, focus, direction]);

  // Reset manual positions only when the graph content changes (not detail-page navigation)
  useEffect(() => {
    setNodePositions(new Map());

  }, [model, compositeKey, direction]);

  // Nodes with manual position overrides applied — used for both NodeCard and EdgePath
  const displayNodes = useMemo<Map<string, GNode>>(() => {
    if (!graphData) return new Map();
    if (focus || nodePositions.size === 0) return graphData.nodes;
    const m = new Map(graphData.nodes);
    for (const [id, pos] of nodePositions) {
      const n = m.get(id);
      if (n) m.set(id, { ...n, x: pos.x, y: pos.y });
    }
    return m;
  }, [graphData, nodePositions, focus]);

  // Derive graph-node id from selection
  const source = selection?.kind === 'feature' ? featureSource(modelFeatures(model), selection) : undefined;
  const selectedNodeId = !selection || (selection.compositePath ?? []).join('\0') !== compositeKey ? null
    : selection.kind === 'node' ? `node:${selection.id}`
    : selection.kind === 'input' ? `input:${selection.id}`
    : selection.kind === 'output' ? `output:${selection.id}`
    : source !== undefined ? `input:${source}`
    : null;

  // Search, Inspector selection and playback can move outside the focused branch.
  useLayoutEffect(() => {
    if (focus && selectedNodeId && !graphData?.nodes.has(selectedNodeId)) setFocus(null);
  }, [focus, selectedNodeId, graphData]);

  const choice = analysis === 'profile' ? null : analysis;
  const tracing = !!choice;
  const featureIndex = useMemo(() => {
    if (!tracing || !model) return null;
    try { return buildFeatureIndex(model); }
    catch { return null; }
  }, [model, tracing]);
  const trace = useMemo(() => choice && featureIndex ? traceFeature(featureIndex, choice) : null, [choice, featureIndex]);
  const highlights = useMemo(() => {
    if (!trace || !graphData) return;
    const stages = trace.stages.filter(s => sameScope(s.path, compositePath));
    const nodes = new Set(stages.map(s => 'node:' + s.node.name));
    const edges = new Set<string>();
    const incoming = new Map(stages.map(s => ['node:' + s.node.name, new Set(s.inputs.map(p => p.name))]));
    if (!compositePath.length) for (const p of trace.sources) nodes.add('input:' + p.name);
    for (const edge of graphData.edges) {
      if (incoming.get(edge.toId)?.has(edge.valueName)) {
        edges.add(edge.id);
        nodes.add(edge.fromId);
      }
    }
    return { nodes, edges };
  }, [trace, compositePath, graphData]);

  const lineage = useMemo(
    () => !analysis && selectedNodeId && graphData && graphData.nodes.has(selectedNodeId)
      ? computeLineage(selectedNodeId, graphData.edges)
      : null,
    [analysis, selectedNodeId, graphData],
  );

  // ── Inference playback ──────────────────────────────────────────────────────

  const [isPlaying, setIsPlaying] = useState(false);

  // Steps for the scope currently on screen — see resolveScopedSteps().
  const scopedSteps = useMemo(
    () => resolveScopedSteps(inferenceSteps, compositePath),
  // eslint-disable-next-line react-hooks/exhaustive-deps
    [inferenceSteps, compositeKey]);

  const scopedIdx = scopedSteps?.[inferenceStepIdx] ? inferenceStepIdx : -1;
  const activeStep = scopedSteps?.[scopedIdx];
  const timeline = useMemo(
    () => playbackTimeline(inferenceSteps, state.collapsedComposites, breakpoints, model?.nodes),
    [inferenceSteps, state.collapsedComposites, breakpoints, model],
  );
  const sequence = timeline.stops;
  const position = sequence.findIndex(item => item.step === activeStep);

  const stepsById = useMemo(() => new Map(scopedSteps?.map(step => [step.nodeId, step])), [scopedSteps]);
  const profile = useMemo(() => analysis === 'profile' && scopedSteps?.length
    ? executionProfile(scopedSteps) : null, [analysis, scopedSteps]);
  useEffect(() => { setAnalysis(null); }, [model]);
  useEffect(() => { if (analysis === 'profile' && !profile) setAnalysis(null); }, [analysis, profile]);

  const analyzing = !!analysis;
  const canInspect = scopedIdx >= 0 && (maximized || (!isNarrow && !state.panels.inspector));
  const resultsOpen = canInspect && !resultsHidden;
  useEffect(() => { setResultsHidden(!maximized); }, [inferenceSteps, maximized]);

  // Pause on manual navigation but keep playing across automatic graph changes.
  const playingDestination = useRef<PlaybackStep['step'] | null>(null);
  useEffect(() => { setIsPlaying(false); }, [inferenceSteps, interactive]);
  useEffect(() => {
    if (playingDestination.current !== activeStep) setIsPlaying(false);
    playingDestination.current = null;
  }, [activeStep, compositeKey]);

  const jump = useCallback((item: PlaybackStep) => {
    dispatch({ type: 'SET_INFERENCE_STEP_IDX', path: item.path, idx: item.index });
  }, [dispatch]);

  const toggleGroup = useCallback((item: PlaybackStep) => {
    setIsPlaying(false);
    dispatch({ type: 'TOGGLE_COMPOSITE_STEPS', path: item.path, idx: item.index });
  }, [dispatch]);

  const playStep = useCallback((item: PlaybackStep) => {
    playingDestination.current = item.step;
    jump(item);
    setIsPlaying(!item.breakpoint && item !== sequence[sequence.length - 1]);
  }, [jump, sequence]);

  useEffect(() => {
    if (!isPlaying || !interactive || position < 0) return;
    const next = sequence[position + 1];
    if (!next) { setIsPlaying(false); return; }
    const timer = window.setTimeout(() => playStep(next), 700);
    return () => window.clearTimeout(timer);
  }, [isPlaying, interactive, sequence, position, playStep]);

  // Which nodes in this scope have been executed so far (steps 0..scopedIdx)
  const executedNodeIds = useMemo<Set<string>>(() => {
    if (!scopedSteps || scopedIdx < 0) return new Set();
    const s = new Set<string>();
    for (let i = 0; i <= scopedIdx; i++) s.add(scopedSteps[i].nodeId);
    return s;
  }, [scopedSteps, scopedIdx]);

  const stepOut = useCallback(() => {
    setIsPlaying(false);
    setShowScope(false);
    setAnalysis(null);
    dispatch({ type: 'STEP_OUT' });
  }, [dispatch]);

  const activeNodeId = analysis ? null : activeStep?.nodeId ?? null;

  const activeNode = activeNodeId ? displayNodes.get(activeNodeId) : undefined;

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
  }, [model, compositeKey, direction, maximized, focus, analyzing]);

  // Follow step changes after fitting the graph. Keep the header of a tall
  // node in view and leave space for playback below it. Manual pans stay put.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!activeNode || !el) return;
    const { clientWidth: width, clientHeight: height } = el;
    setView(v => {
      const x = (activeNode.x + activeNode.w / 2) * v.scale;
      const top = activeNode.y * v.scale;
      const h = Math.min(activeNode.h * v.scale, height * 0.4);
      const y = top + h / 2;
      if (x + v.tx >= width * 0.3 && x + v.tx <= width * 0.7 &&
          top + v.ty >= 36 && y + v.ty >= height * 0.3 && y + v.ty <= height * 0.65) return v;
      return { ...v, tx: width / 2 - x, ty: Math.max(36, height * 0.45 - h / 2) - top };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStep, compositeKey, maximized, direction, focus, analyzing]);

  // Expand a fitted graph with the canvas. Preserve manual zoom and the center
  // of the viewport when toggling panels or dragging the resize handles.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!graphData || !el) return;
    let width = el.clientWidth, height = el.clientHeight;
    const observer = new ResizeObserver(() => {
      const w = el.clientWidth, h = el.clientHeight;
      if (w === width && h === height) return;
      const fit = graphView(graphData.bbox, width, height);
      const dx = (w - width) / 2, dy = (h - height) / 2;
      width = w;
      height = h;
      setView(v => !maximized && v.scale === fit.scale && v.tx === fit.tx && v.ty === fit.ty
        ? graphView(graphData.bbox, w, h)
        : { ...v, tx: v.tx + dx, ty: v.ty + dy });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [maximized, graphData, analyzing]);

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

  const locateRequest = useRef<Selection | 'current' | null>(null);
  useLayoutEffect(() => {
    if (selection && selectedNode && (selection === locateRequest.current || locateRequest.current === 'current')) {
      locateRequest.current = null;
      zoomToSelection();
    }
  }, [selection, selectedNode, zoomToSelection]);

  const lastSearch = useRef<GraphCanvasProps['focusRequest']>(null);
  useLayoutEffect(() => {
    if (!focusRequest || focusRequest.selection !== selection || lastSearch.current === focusRequest) return;
    if (focus && !selectedNode) return;
    lastSearch.current = focusRequest;
    setIsPlaying(false);
    setShowScope(false);
    if (focusRequest.traceSlot != null) {
      setFocus(null);
      setAnalysis({ nodeName: selection.id, compositePath: selection.compositePath ?? [], index: focusRequest.traceSlot });
    } else {
      setAnalysis(null);
      zoomToSelection();
    }
  }, [focusRequest, selection, focus, selectedNode, zoomToSelection]);

  // After a manual pan or zoom, an Inspector selection can be off-screen.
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
    if (!e.isPrimary || e.button !== 0) return;
    e.currentTarget.focus({ preventScroll: true });
    // On touch screens a swipe anywhere pans the graph.
    const nodeEl = (e.target as Element).closest('[data-node]') as Element | null;
    if (!focus && nodeEl && e.pointerType !== 'touch') {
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
  }, [displayNodes, focus]);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    // On pointermove, button is normally -1. buttons tracks the held buttons.
    if (!e.isPrimary || !(e.buttons & 1)) return;
    if (nodeDrag.current) {
      const d = nodeDrag.current;
      const dx = e.clientX - d.startMX;
      const dy = e.clientY - d.startMY;
      // Keep the click tolerance in screen pixels at every zoom level.
      if (!d.moved && Math.hypot(dx, dy) <= 3) return;
      d.moved = true;
      const scale = viewRef.current.scale;
      setNodePositions(prev => {
        const next = new Map(prev);
        next.set(d.nodeId, { x: d.startNX + dx / scale, y: d.startNY + dy / scale });
        return next;
      });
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
    if (selection && selection.kind !== 'composite' && (selection.kind !== 'overview' || compositePath.length)) {
      dispatch({ type: 'SET_SELECTION', selection: null });
    }
  }, [selection, compositePath, dispatch]);

  const handleNodeClick = useCallback((node: GNode) => {
    if (justDragged.current) return;
    if (node.modelNode) setIsPlaying(false);
    if (node.kind === 'input') {
      if (tracing && compositePath.length === 0) setAnalysis({ source: node.label, index: 0 });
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
  }, [dispatch, compositePath, tracing]);

  const handleDblClick = useCallback((e: React.MouseEvent<SVGSVGElement>) => {
    if (justDragged.current) return;
    const nodeEl = (e.target as Element).closest('[data-node]') as Element | null;
    if (!nodeEl) return;
    const nodeId = nodeEl.getAttribute('data-node');
    if (!nodeId) return;
    const gnode = displayNodes.get(nodeId);
    const node = gnode?.modelNode;
    if (!node) return;

    const entry = modelEntry(node, compositePath);
    if (entry) dispatch({ type: 'NAV_PUSH', entry });
  }, [displayNodes, compositePath, dispatch]);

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
    if (position < 0) return;
    if (isPlaying) { setIsPlaying(false); return; }
    if (position === sequence.length - 1) { playStep(sequence[0]); return; }
    jump(sequence[position]);
    setIsPlaying(true);
  }, [isPlaying, position, sequence, playStep, jump]);

  const stepBy = useCallback((offset: number) => {
    if (position < 0) return;
    setIsPlaying(false);
    jump(sequence[Math.max(0, Math.min(sequence.length - 1, position + offset))]);
  }, [jump, sequence, position]);

  useEffect(() => {
    if (!interactive || menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (ignoreShortcut(e) || e.ctrlKey || e.metaKey || (e.shiftKey && e.key !== '+')) return;
      switch (e.key.toLowerCase()) {
        case 'escape': if (analysis) setAnalysis(null); else if (focus) setFocus(null); else clearSelection(); break;
        case 'f': handleFitView(); break;
        case 'z': zoomToSelection(); break;
        case 'r':
          if (!canInspect) return;
          if (!e.repeat) {
            if (analysis) { setAnalysis(null); setResultsHidden(false); }
            else setResultsHidden(hidden => !hidden);
          }
          break;
        case '1': zoom('actual'); break;
        case '+': case '=': zoom(1.2); break;
        case '-': zoom(1 / 1.2); break;
        case ' ':
          if (!scopedSteps?.length || (e.target instanceof Element && e.target.closest('button, [role="button"]'))) return;
          if (!e.repeat) togglePlayback();
          break;
        case 'arrowup':
          if (!activeStep || !compositePath.length) return;
          if (!e.repeat) stepOut();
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
  }, [interactive, menu, analysis, focus, canInspect, clearSelection, handleFitView, zoomToSelection, zoom, scopedSteps, togglePlayback, stepBy, activeStep, compositePath, stepOut]);

  if (!model || !graphData) return null;

  const isNodeDragging = Boolean(nodeDrag.current?.moved);
  const isPanDragging = Boolean(panDrag.current);
  const cursor = isNodeDragging ? 'grabbing' : isPanDragging ? 'grabbing' : 'grab';

  const nodes = [...displayNodes.values()];
  const marker = activeNode && containerRef.current && stepLabelPosition(
    activeNode, nodes, view, containerRef.current.clientWidth, containerRef.current.clientHeight,
  );

  const result = resultsOpen && scopedSteps ? resultStep(scopedSteps, scopedIdx, selectedNodeId) : null;
  const resultNode = result && fullGraph?.nodes.get(result.nodeId)?.modelNode;

  function showActions(node: GNode, x: number, y: number) {
    setIsPlaying(false);
    if (selectedNodeId !== node.id) handleNodeClick(node);
    setMenu({ node, x, y });
  }

  function openAnalysis(mode: 'profile' | 'lineage') {
    if (mode === 'profile' ? profile : tracing) { setAnalysis(null); return; }
    setShowScope(false);
    setIsPlaying(false);
    setFocus(null);
    if (mode === 'profile') { setAnalysis(mode); return; }
    const name = source ?? (selection?.kind === 'input' && !compositePath.length ? selection.id : undefined);
    const input = model?.inputs?.find(i => i.name === name) ?? model?.inputs?.[0];
    if (input) {
      const index = selection?.kind === 'feature'
        ? [...sourceColumns(input)].find(([, label]) => label === selection.id)?.[0] : 0;
      setAnalysis({ source: input.name, index: Math.max(0, index ?? 0) });
    }
  }

  const viewport = (
    <div ref={containerRef} className="graph-viewport" data-results={scopedSteps?.length ? true : undefined} style={styles.root}>
      {/* Toolbar */}
      <div style={styles.toolbar}>
        <ToolBtn label="+" title={shortcuts.zoomIn} onClick={() => zoom(1.2)} />
        <ToolBtn label="−" title={shortcuts.zoomOut} onClick={() => zoom(1 / 1.2)} />
        <ToolBtn label="⊡" title={shortcuts.fit} onClick={handleFitView} />
        <ToolBtn label="◎" title={shortcuts.selection} disabled={!selectedNode} onClick={zoomToSelection} />
        <button style={{ ...btnStyles.base, opacity: selectedNode ? 1 : 0.4 }} disabled={!selectedNode}
          title="Node actions · Focus or set breakpoint" aria-label="Node actions"
          onClick={e => {
            const rect = e.currentTarget.getBoundingClientRect();
            if (selectedNode) showActions(selectedNode, rect.right + 5, rect.top);
          }}>•••</button>
        <ToolBtn label="⊞" title="Scope view" active={showScope} onClick={() => { setAnalysis(null); setShowScope(s => !s); }} />
        <ToolBtn title="Feature lineage" active={tracing} disabled={!model.inputs?.length}
          label={<svg aria-hidden="true" width="17" height="17" viewBox="0 0 18 18" stroke="currentColor" fill="none" strokeWidth="1.6">
            <path d="M5 9h4V4h4M9 9v5h4"/><circle cx="3" cy="9" r="2"/><circle cx="15" cy="4" r="2"/><circle cx="15" cy="14" r="2"/>
          </svg>} onClick={() => openAnalysis('lineage')} />
        <ToolBtn title={scopedSteps?.length ? 'Execution profile' : 'Execution profile · Run Debug first'}
          active={!!profile} disabled={!scopedSteps?.length} onClick={() => openAnalysis('profile')}
          label={<svg aria-hidden="true" width="17" height="17" viewBox="0 0 18 18" stroke="currentColor" strokeWidth="2.6">
            <path d="M4 15V9M9 15V3M14 15V6"/>
          </svg>} />
        <ToolBtn label={direction === 'LR' ? '↕' : '↔'}
          title={direction === 'LR' ? 'Switch to top-down layout' : 'Switch to left-right layout'}
          onClick={() => dispatch({ type: 'TOGGLE_GRAPH_DIRECTION' })} />
      </div>

      {focus && <button className="reset-focus" title={focusLabels[focus.mode] + ' · ' + displayNodes.get(focus.id)?.label}
        onClick={() => setFocus(null)}>Reset focus ×</button>}
      {menu && <NodeActions {...menu} breakpoint={hasBreakpoint(menu.node.id)} onClose={() => setMenu(null)}
        onFocus={mode => { setAnalysis(null); setFocus({ id: menu.node.id, mode }); setMenu(null); }}
        onBreakpoint={() => {
          const key = breakpointKey(menu.node.id);
          const next = new Set(breakpoints);
          if (next.has(key)) next.delete(key);
          else next.add(key);
          setBreakpoints(next);
          setMenu(null);
        }} />}

      {/* SVG canvas */}
      <svg
        ref={svgRef}
        tabIndex={-1}
        aria-label="Model graph"
        className={highlights ? 'feature-lineage' : lineage && !activeStep ? 'graph-lineage' : undefined}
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
        onContextMenu={e => {
          const id = (e.target as Element).closest('[data-node]')?.getAttribute('data-node');
          const node = id && displayNodes.get(id);
          if (!node) return;
          e.preventDefault();
          showActions(node, e.clientX, e.clientY);
        }}
        onDoubleClick={handleDblClick}
      >
        <g transform={`translate(${view.tx},${view.ty}) scale(${view.scale})`}>
          {/* Edges */}
          {graphData.edges.map(edge => {
            const isActiveEdge = activeNodeId ? activeEdgeIds.has(edge.id) : false;
            const isInputEdge = activeNodeId ? edge.toId === activeNodeId : false;
            const isOutputEdge = activeNodeId ? edge.fromId === activeNodeId : false;
            const isCompletedEdge = !analysis && !activeNodeId && executedNodeIds.has(edge.fromId);
            const hovered = hoveredEdgeId === edge.id;
            const tensor = stepsById.get(edge.fromId)?.outputs[edge.fromPortName] ??
              stepsById.get(edge.toId)?.inputs[edge.toPortName];
            return (
              <EdgePath
                key={edge.id}
                edge={edge}
                tensor={hovered && tensor && edge.fields?.length
                  ? debugColumns(model, compositePath, tensor, edge.valueName, edge.fields) : tensor}
                nodes={displayNodes}
                direction={direction}
                hovered={hovered}
                adjacent={edge.fromId === hoveredNodeId || edge.toId === hoveredNodeId}
                selected={
                  highlights?.edges.has(edge.id) || isActiveEdge ||
                  (lineage ? (lineage.upEdgeIds.has(edge.id) || lineage.downEdgeIds.has(edge.id)) : false)
                }
                dimmed={
                  highlights ? !highlights.edges.has(edge.id) : activeNodeId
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
            const entry = node.modelNode && modelEntry(node.modelNode, compositePath);
            const isActive = node.id === activeNodeId;
            const isDone = !analysis && !isActive && executedNodeIds.has(node.id);
            const isPending = !!activeNodeId && !isActive && !isDone;
            return (
              <NodeCard
                key={node.id}
                node={node}
                breakpoint={hasBreakpoint(node.id)}
                timing={profile?.byId.get(node.id)}
                detail={view.scale < 0.3 ? 'overview' : view.scale < 0.7 ? 'summary' : 'full'}
                direction={direction}
                selected={node.id === selectedNodeId && (!highlights || highlights.nodes.has(node.id))}
                dimmed={
                  highlights ? !highlights.nodes.has(node.id) :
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
                viewer={entry ? { label: entry.label, open: () => {
                  if (selectedNodeId !== node.id) handleNodeClick(node);
                  dispatch({ type: 'NAV_PUSH', entry });
                } } : undefined}
                onToggleCollapse={() => handleToggleCollapse(node.id)}
              />
            );
          })}

          {/* Narrow layouts use the value card when the inspector is a closed drawer. */}
          {isNarrow && !maximized && activeStep && activeNodeId && (() => {
            const node = displayNodes.get(activeNodeId);
            return node ? (
              <StepOverlay
                step={activeStep}
                inputEntries={debugInputs(model, compositePath, node.modelNode, activeStep)}
                node={node}
                canvasW={(containerRef.current?.clientWidth ?? 800) / view.scale}
                canvasH={(containerRef.current?.clientHeight ?? 600) / view.scale}
              />
            ) : null;
          })()}
        </g>
      </svg>

      {marker && (
        <div className="current-step-label" data-side={marker.side} aria-hidden="true"
          style={{ left: marker.left, top: marker.top, maxWidth: marker.maxWidth }}>
          Current step
          {marker.showName && <code>{activeNode.label}</code>}
        </div>
      )}

      <MiniMap
        activeNode={activeNode}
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
            setIsPlaying(false);
            dispatch({ type: 'SET_SELECTION', selection: { kind: 'node', id: nodeId.replace(/^node:/, ''), compositePath } });
          }}
        />
      )}

      {position >= 0 && (
        <PlaybackBar
          timeline={timeline}
          stepIdx={position}
          onToggleGroup={index => toggleGroup(sequence[index])}
          parent={compositePath[compositePath.length - 1]}
          onStepOut={stepOut}
          isPlaying={isPlaying}
          onToggle={togglePlayback}
          onLocate={() => {
            setIsPlaying(false);
            setAnalysis(null);
            setShowScope(false);
            locateRequest.current = 'current';
            jump(sequence[position]);
          }}
          onJump={index => { setIsPlaying(false); jump(sequence[index]); }}
          onClose={() => { setIsPlaying(false); dispatch({ type: 'SET_INFERENCE_STEPS', steps: null }); }}
        />
      )}

      {/* Scale indicator */}
      <button style={styles.scaleIndicator} {...shortcuts.actual.props} onClick={() => zoom('actual')}>
        {Math.round(view.scale * 100)}%
      </button>
    </div>
  );

  return (
    <div className="graph-workspace" data-stacked={isNarrow || undefined}>
      {viewport}
      {analysis && <aside className="step-results analysis" aria-label={profile ? 'Execution profile' : 'Feature lineage'}>
        <button className="step-results-toggle" onClick={() => setAnalysis(null)} title="Close panel (Esc)">
          {profile ? 'Execution profile' : 'Feature lineage'}<span aria-hidden="true">×</span>
        </button>
        <div className="step-results-body">
          {profile && <ProfilePanel profile={profile} active={scopedIdx} jump={i => { setIsPlaying(false); dispatch({ type: 'SET_INFERENCE_STEP_IDX', idx: i }); }} />}
          {tracing && !featureIndex && <p className="analysis-summary">Unable to trace this graph. Check the model inputs and tensor sizes.</p>}
          {featureIndex && trace && choice && <LineagePanel index={featureIndex} trace={trace} choice={choice}
            pick={setAnalysis} selected={selection} locate={target => {
              setIsPlaying(false);
              locateRequest.current = target;
              dispatch({ type: 'LOCATE', selection: target });
            }} />}
        </div>
      </aside>}
      {!analysis && canInspect && <aside className="step-results" aria-label="Step results" data-collapsed={resultsHidden || undefined}>
        <button className="step-results-toggle" {...shortcuts.results.props} aria-expanded={resultsOpen}
          onClick={() => setResultsHidden(hidden => !hidden)}>
          <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" fill="none" aria-hidden="true">
            <rect x="1.5" y="2.5" width="13" height="11" rx="2" />
            <path d={isNarrow ? 'M2 9h12' : 'M10 3v10'} />
          </svg>
          Step results
          <span aria-hidden="true">{resultsOpen ? '−' : '+'}</span>
        </button>
        {resultsOpen && (result && resultNode ?
          <div className="step-results-body" key={compositeKey + ':' + result.nodeId}>
            <div className="step-results-title">
              <span>{result === activeStep ? 'Active step' : 'Selected node'}</span>
              <strong>{result.nodeName}</strong>
            </div>
            <ExecutionDetails node={resultNode} step={result} scope={compositePath} />
          </div> : <p className="step-results-body">No execution was recorded for this node.</p>)}
      </aside>}
    </div>
  );
}

function ToolBtn({ label, title, active, disabled, onClick }: { label: React.ReactNode; title: string | Shortcut; active?: boolean; disabled?: boolean; onClick: () => void }) {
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
