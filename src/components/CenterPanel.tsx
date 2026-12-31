import React, { useState, useRef, useCallback, useEffect } from 'react';
import { TransformationViewer } from './views/TransformationViewer.tsx';
import { isTransformation, type ModelView } from '../modelViewer.ts';
import type { Panel } from '../layoutPreference.ts';
import type { Selection } from '../state.ts';
import { ModelSearch } from './ModelSearch.tsx';
import { ignoreShortcut, shortcuts } from './shortcuts.ts';
import { ShortcutHelp } from './ShortcutHelp.tsx';
import { resolveFeatureContext } from './featureContext.ts';
import type { OMLEModel } from '@openmle/omle';
import { useApp } from '../App.tsx';
import { BreadcrumbBar } from './BreadcrumbBar.tsx';
import { TraceSlot } from './graph/AnalysisPanel.tsx';
import { GraphCanvas } from './graph/GraphCanvas.tsx';
import { EnsembleViewer } from './views/EnsembleViewer.tsx';
import { TreeViewer } from './views/TreeViewer.tsx';
import { ClusteringDetailViewer } from './views/ClusteringDetailViewer.tsx';
import { LinearDetailViewer } from './views/LinearDetailViewer.tsx';
import { NaiveBayesDetailViewer } from './views/NaiveBayesDetailViewer.tsx';
import { SVMDetailViewer } from './views/SVMDetailViewer.tsx';
import { NeuralNetworkViewer } from './views/NeuralNetworkViewer.tsx';
import { findNodeAtPath } from './graph/layout.ts';
import { AnomalyDetectionViewer } from './views/AnomalyDetectionViewer.tsx';
import { AssociationRulesViewer } from './views/AssociationRulesViewer.tsx';
import { KNNViewer } from './views/KNNViewer.tsx';
import { Welcome } from './Welcome.tsx';
import { JsonView } from './shared/JsonView.tsx';

function ModelDetail({ model, view }: { model: OMLEModel; view: ModelView }) {
  const { nodeName, compositePath } = view;
  const scope = compositePath.length
    ? findNodeAtPath(model.nodes ?? [], compositePath.slice(0, -1), compositePath[compositePath.length - 1])?.composite
    : model;
  const node = scope?.nodes?.find(n => n.name === nodeName);
  if (!node) return <ErrorView msg={`Node "${nodeName}" not found`} />;

  const scopedModel = { ...model, nodes: scope?.nodes };
  if (isTransformation(view.kind)) {
    return <TransformationViewer model={scopedModel} node={node} kind={view.kind} />;
  }
  const ctx = resolveFeatureContext(scopedModel, node);
  const features = { featureNames: ctx.names, featureTooltips: ctx.tooltips, inputLabel: ctx.inputLabel };
  switch (view.kind) {
    case 'tree_ensemble':
      return node.tree_ensemble && <EnsembleViewer nodeName={nodeName} compositePath={compositePath} ensemble={node.tree_ensemble} {...features} />;
    case 'tree': {
      const tree = node.tree_ensemble?.trees?.[view.treeIndex] ?? (view.treeIndex === 0 ? node.tree : undefined);
      return tree
        ? <TreeViewer treeIndex={view.treeIndex} tree={tree} ensemble={node.tree_ensemble} standalone={!!node.tree} {...features} />
        : <ErrorView msg={`Tree ${view.treeIndex} not found in "${nodeName}"`} />;
    }
    case 'clustering':
      return node.clustering && <ClusteringDetailViewer clustering={node.clustering} {...features} />;
    case 'linear':
      return node.linear && <LinearDetailViewer linear={node.linear} {...features} />;
    case 'naive_bayes':
      return node.naive_bayes && <NaiveBayesDetailViewer nb={node.naive_bayes} {...features} />;
    case 'svm':
      return node.svm && <SVMDetailViewer svm={node.svm} {...features} />;
    case 'neural_network':
      return node.neural_network && <NeuralNetworkViewer nn={node.neural_network} {...features} />;
    case 'anomaly_detection':
      return node.anomaly_detection && <AnomalyDetectionViewer node={node} detector={node.anomaly_detection} featureNames={ctx.names} />;
    case 'association_rules':
      return <AssociationRulesViewer node={node} />;
    case 'knn':
      return <KNNViewer node={node} {...features} />;
  }
}

interface CenterPanelProps {
  maximized: boolean;
  narrow: boolean;
  onTogglePanel: (panel: Panel) => void;
  onToggleMaximize: () => void;
  drawerOpen: boolean;
  showInspector: () => void;
}

export function CenterPanel({ maximized, narrow, onTogglePanel, onToggleMaximize, drawerOpen, showInspector }: CenterPanelProps) {
  const { state, dispatch, openFilePicker } = useApp();
  const { model, navHistory, navCursor, showJsonEditor } = state;
  const setShowJsonEditor = (visible: boolean) => dispatch({ type: 'SET_JSON_EDITOR', visible });
  const [dialog, setDialog] = useState<'search' | 'shortcuts' | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ selection: Selection; traceSlot?: number } | null>(null);
  const shortcutsEnabled = !showJsonEditor && !drawerOpen && !dialog;

  useEffect(() => {
    if (!shortcutsEnabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (ignoreShortcut(e) || e.repeat) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        openFilePicker();
      } else if (e.key === '?' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setDialog('shortcuts');
      } else if (model && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setDialog('search');
      } else if (model && e.shiftKey && !e.ctrlKey && !e.metaKey) {
        const key = e.key.toLowerCase();
        if (key === 'f') onToggleMaximize();
        else if (maximized || narrow) return;
        else if (key === 'b') onTogglePanel('bottom');
        else if (key === 'i') onTogglePanel('inspector');
        else return;
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shortcutsEnabled, openFilePicker, model, maximized, narrow, onTogglePanel, onToggleMaximize]);

  function locate(selection: Selection, traceSlot?: number) {
    setDialog(null);
    dispatch({ type: 'LOCATE', selection });
    setFocusRequest({ selection, traceSlot });
    if (selection.kind === 'tensor' || selection.kind === 'feature') showInspector();
  }

  const help = dialog === 'shortcuts' && <ShortcutHelp onDismiss={() => setDialog(null)} />;
  const toolbar = <BreadcrumbBar onTogglePanel={narrow || maximized ? undefined : onTogglePanel}
    onSearch={() => setDialog('search')} maximized={maximized} onToggleMaximize={onToggleMaximize} />;
  if (!model) {
    return <div style={styles.root}>
      {toolbar}
      {showJsonEditor ? <JsonEditorPanel onClose={() => setShowJsonEditor(false)} />
        : <Welcome onOpenJson={() => setShowJsonEditor(true)} />}
      {help}
    </div>;
  }

  const currentView = navHistory[navCursor]?.view ?? { kind: 'top_graph' };
  const isGraphView = currentView.kind === 'top_graph' || currentView.kind === 'composite';

  const detailView = isGraphView ? null : (
    <TraceSlot.Provider value={slot => locate({
      kind: 'node', id: currentView.nodeName, compositePath: currentView.compositePath,
    }, slot)}>
      <ModelDetail key={JSON.stringify(currentView)} model={model} view={currentView} />
    </TraceSlot.Provider>
  );

  const graphVisible = isGraphView && !showJsonEditor;

  return (
    <div style={styles.root}>
      {toolbar}
      {help}
      {dialog === 'search' && <ModelSearch model={model} onPick={locate} onDismiss={() => setDialog(null)} />}
      <div style={styles.canvas}>
        {/* Always keep GraphCanvas mounted so pan/zoom/positions survive all navigation */}
        <div style={{ position: 'absolute', inset: 0, visibility: graphVisible ? 'visible' : 'hidden', pointerEvents: graphVisible ? 'auto' : 'none' }}>
          <GraphCanvas interactive={shortcutsEnabled && graphVisible} maximized={maximized} focusRequest={focusRequest} />
        </div>
        {!isGraphView && !showJsonEditor && (
          <div style={{ position: 'absolute', inset: 0 }}>
            {detailView}
          </div>
        )}
        {showJsonEditor && (
          <div style={{ position: 'absolute', inset: 0 }}>
            <JsonEditorPanel onClose={() => setShowJsonEditor(false)} />
          </div>
        )}
      </div>
    </div>
  );
}

// ── JSON editor panel ─────────────────────────────────────────────────────────

function JsonEditorPanel({ onClose }: { onClose: () => void }) {
  const { loadJson, state } = useApp();
  const [text, setText] = useState(() =>
    state.model ? JSON.stringify(state.model, null, 2) : '',
  );
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'view' | 'edit'>(state.model ? 'view' : 'edit');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const handleLoad = useCallback(() => {
    setError(null);
    const err = loadJson(text);
    if (err) { setError(err); } else { onClose(); }
  }, [loadJson, text, onClose]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const el = textareaRef.current!;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = text.slice(0, start) + '  ' + text.slice(end);
      setText(next);
      requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = start + 2; });
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') handleLoad();
  }, [text, handleLoad]);

  const isView = mode === 'view' && !!state.model;

  return (
    <div style={styles.editorRoot}>
      <div style={styles.editorHeader}>
        <span style={styles.editorTitle}>JSON editor</span>
        <div style={{ flex: 1 }} />

        {state.model && (
          <div style={styles.modeTabs}>
            <button
              style={{ ...styles.modeTab, ...(isView ? styles.modeTabActive : {}) }}
              onClick={() => setMode('view')}
            >
              View
            </button>
            <button
              style={{ ...styles.modeTab, ...(!isView ? styles.modeTabActive : {}) }}
              onClick={() => setMode('edit')}
            >
              Edit
            </button>
          </div>
        )}

        {!isView && <span style={styles.editorHint}>{shortcuts.loadJson.key} to load</span>}
        <div style={styles.editorActions}>
          {!isView && (
            <button style={{ ...styles.editorBtn, ...styles.editorBtnPrimary }} {...shortcuts.loadJson.props} onClick={handleLoad}>
              Load model
            </button>
          )}
          <button style={styles.editorBtn} onClick={onClose}>Close</button>
        </div>
      </div>

      {!isView && error && (
        <div style={styles.editorError}>
          <span style={styles.editorErrorIcon}>✕</span>
          {error}
        </div>
      )}

      {isView ? (
        <div style={styles.editorViewPane}>
          <JsonView value={state.model} />
        </div>
      ) : (
        <textarea
          ref={textareaRef}
          style={styles.editorTextarea}
          value={text}
          onChange={e => { setText(e.target.value); setError(null); }}
          onKeyDown={handleKeyDown}
          placeholder={'{\n  "metadata": { "name": "my-model" },\n  "nodes": [],\n  ...\n}'}
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
        />
      )}
    </div>
  );
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function ErrorView({ msg }: { msg: string }) {
  return <div style={styles.error}>{msg}</div>;
}

// ── Styles ────────────────────────────────────────────────────────────────────

const styles: Record<string, React.CSSProperties> = {
  root: { display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' },
  canvas: { flex: 1, overflow: 'hidden', minHeight: 0, position: 'relative' },
  error: { padding: 24, color: 'var(--t-err)', fontSize: 13 },

  // JSON editor
  editorRoot: { display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', background: 'var(--t-bg)' },
  editorHeader: {
    display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10,
    padding: '8px 14px', borderBottom: '1px solid var(--t-border)', flexShrink: 0,
  },
  editorTitle: { fontSize: 13, fontWeight: 600, color: 'var(--t-text)' },
  editorHint: { fontSize: 11, color: 'var(--t-muted)' },
  editorActions: { display: 'flex', gap: 6 },
  editorBtn: {
    background: 'var(--t-surface)', border: '1px solid var(--t-frame)',
    borderRadius: 5, padding: '4px 12px', cursor: 'pointer',
    fontSize: 12, color: 'var(--t-text2)', fontFamily: 'inherit',
  },
  editorBtnPrimary: {
    background: 'var(--t-accent)', border: '1px solid var(--t-accent)',
    color: 'var(--t-on-accent)',
  },
  editorError: {
    display: 'flex', alignItems: 'flex-start', gap: 8,
    padding: '8px 14px', background: 'var(--t-err-bg)',
    borderBottom: '1px solid var(--t-node-err-b)',
    fontSize: 12, color: 'var(--t-err)', fontFamily: 'monospace',
    flexShrink: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-all',
  },
  editorErrorIcon: { flexShrink: 0, fontFamily: 'sans-serif' },
  editorTextarea: {
    flex: 1, resize: 'none', border: 'none', outline: 'none',
    padding: '14px 16px',
    fontFamily: '"SF Mono", "Fira Code", "Cascadia Code", monospace',
    fontSize: 12, lineHeight: 1.6,
    color: 'var(--t-text2)', background: 'var(--t-canvas)',
    overflowY: 'auto',
  },
  editorViewPane: {
    flex: 1, overflowY: 'auto', padding: 14,
    background: 'var(--t-canvas)',
  },
  modeTabs: {
    display: 'flex', gap: 2,
    background: 'var(--t-surface)',
    border: '1px solid var(--t-frame)',
    borderRadius: 6,
    padding: 2,
  },
  modeTab: {
    background: 'none', border: 'none', cursor: 'pointer',
    padding: '3px 10px', borderRadius: 4,
    fontSize: 12, color: 'var(--t-text3)', fontFamily: 'inherit',
  },
  modeTabActive: {
    background: 'var(--t-active)', color: 'var(--t-text)',
  },
};
