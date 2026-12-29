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
import { OMLEIconHtml } from './shared/OMLEIcon.tsx';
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
  const { state, dispatch } = useApp();
  const { model, navHistory, navCursor } = state;
  const [showJsonEditor, setShowJsonEditor] = useState(false);
  const [dialog, setDialog] = useState<'search' | 'shortcuts' | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ selection: Selection; traceSlot?: number } | null>(null);
  const shortcutsEnabled = !showJsonEditor && !drawerOpen && !dialog;

  useEffect(() => {
    if (!shortcutsEnabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (ignoreShortcut(e) || e.repeat) return;
      if (e.key === '?' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setDialog('shortcuts');
      } else if (model && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setDialog('search');
      } else if (model && e.shiftKey && !e.ctrlKey && !e.metaKey) {
        const key = e.key.toLowerCase();
        if (key === 'f') onToggleMaximize();
        else if (maximized || narrow) return;
        else if (key === 'l') onTogglePanel('sidebar');
        else if (key === 'b') onTogglePanel('bottom');
        else if (key === 'i') onTogglePanel('inspector');
        else return;
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shortcutsEnabled, model, maximized, narrow, onTogglePanel, onToggleMaximize]);

  function locate(selection: Selection, traceSlot?: number) {
    setDialog(null);
    dispatch({ type: 'LOCATE', selection });
    setFocusRequest({ selection, traceSlot });
    if (selection.kind === 'tensor' || selection.kind === 'feature') showInspector();
  }

  const help = dialog === 'shortcuts' && <ShortcutHelp onDismiss={() => setDialog(null)} />;
  if (!model) {
    return showJsonEditor
      ? <JsonEditorPanel onClose={() => setShowJsonEditor(false)} />
      : <><DropTarget onOpenJson={() => setShowJsonEditor(true)} />{help}</>;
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
      {/* Hide breadcrumb when JSON editor is open (editor has its own header) */}
      {!showJsonEditor && <BreadcrumbBar onOpenJsonEditor={() => setShowJsonEditor(true)}
        showFileActions={narrow || maximized || !state.panels.sidebar}
        onTogglePanel={narrow || maximized ? undefined : onTogglePanel}
        onSearch={() => setDialog('search')} maximized={maximized} onToggleMaximize={onToggleMaximize} />}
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

// ── Drop target (no model loaded) ────────────────────────────────────────────

function DropTarget({ onOpenJson }: { onOpenJson: () => void }) {
  const { openFilePicker, loadFile } = useApp();
  const [dragging, setDragging] = useState(false);
  const [showUrl, setShowUrl] = useState(false);

  return (
    <div
      style={{ ...styles.empty, borderColor: dragging ? 'var(--t-accent)' : 'var(--t-border)' }}
      onDragOver={e => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={e => {
        e.preventDefault();
        setDragging(false);
        const file = e.dataTransfer.files[0];
        if (file) void loadFile(file);
      }}
      onClick={openFilePicker}
    >
      <div style={styles.emptyIcon}><OMLEIconHtml size={64} /></div>
      <div style={styles.emptyTitle}>OMLE Viewer</div>
      <div style={styles.emptyDesc}>Drop an OMLE model file here to inspect and debug your model</div>
      <div style={styles.emptyHint}>Supports .json and .omle files</div>

      <div style={styles.divider}>
        <span style={styles.dividerLine} />
        <span style={styles.dividerText}>or</span>
        <span style={styles.dividerLine} />
      </div>

      <div style={styles.altBtnRow}>
        <button
          style={styles.jsonBtn}
          onClick={e => { e.stopPropagation(); onOpenJson(); }}
        >
          <span style={styles.jsonBtnIcon}>{'{ }'}</span>
          Paste JSON
        </button>
        <button
          style={styles.jsonBtn}
          aria-expanded={showUrl}
          onClick={e => { e.stopPropagation(); setShowUrl(v => !v); }}
        >
          <span style={styles.jsonBtnIcon}>🔗</span>
          Load from URL
        </button>

        {/* Positioned under the buttons, out of flow, so opening it doesn't shift the screen */}
        {showUrl && <UrlForm onCancel={() => setShowUrl(false)} />}
      </div>
    </div>
  );
}

// ── Load-from-URL form ────────────────────────────────────────────────────────

function UrlForm({ onCancel }: { onCancel: () => void }) {
  const { loadUrl } = useApp();
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!url.trim() || loading) return;
    setLoading(true);
    setError(null);
    const err = await loadUrl(url);
    // On success the model loads and this form unmounts with the drop target.
    if (err) { setError(err); setLoading(false); }
  };

  return (
    // Clicks inside the form must not reach the drop target's file picker.
    <div style={styles.urlForm} onClick={e => e.stopPropagation()}>
      <div style={styles.urlRow}>
        <input
          autoFocus
          type="url"
          style={styles.urlInput}
          value={url}
          placeholder="https://…/model.omle"
          disabled={loading}
          onChange={e => { setUrl(e.target.value); setError(null); }}
          onKeyDown={e => {
            if (e.key === 'Enter') void submit();
            if (e.key === 'Escape') onCancel();
          }}
          spellCheck={false}
          autoComplete="off"
        />
        <button
          style={{ ...styles.editorBtn, ...styles.editorBtnPrimary, opacity: url.trim() && !loading ? 1 : 0.6 }}
          disabled={!url.trim() || loading}
          {...shortcuts.loadUrl.props}
          onClick={() => void submit()}
        >
          {loading ? 'Loading…' : 'Load'}
        </button>
        <button style={styles.editorBtn} disabled={loading} {...shortcuts.cancelUrl.props} onClick={onCancel}>Cancel</button>
      </div>
      {error
        ? <div style={styles.urlError}>{error}</div>
        : <div style={styles.urlHint}>Any direct link to a .omle or .json file.</div>}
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

  // Welcome screen
  empty: {
    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
    height: '100%', gap: 12, border: '1.5px dashed', margin: 24, borderRadius: 12,
    cursor: 'pointer', transition: 'border-color 0.15s',
  },
  emptyIcon: { fontSize: 48, lineHeight: 1 },
  emptyTitle: { fontSize: 18, fontWeight: 600, color: 'var(--t-accent)' },
  emptyDesc: { fontSize: 13, color: 'var(--t-text4)', maxWidth: 360, textAlign: 'center', lineHeight: 1.6 },
  emptyHint: { fontSize: 11, color: 'var(--t-muted)', marginTop: 4 },
  divider: { display: 'flex', alignItems: 'center', gap: 10, width: '60%', maxWidth: 280, margin: '4px 0' },
  dividerLine: { flex: 1, height: 1, background: 'var(--t-border)' },
  dividerText: { fontSize: 11, color: 'var(--t-muted)' },
  jsonBtn: {
    display: 'flex', alignItems: 'center', gap: 7, marginTop: 12,
    background: 'var(--t-surface)', border: '1px solid var(--t-frame)',
    borderRadius: 7, padding: '7px 16px', cursor: 'pointer',
    fontSize: 12, color: 'var(--t-text3)', fontFamily: 'inherit',
  },
  jsonBtnIcon: { fontFamily: 'monospace', fontSize: 12, color: 'var(--t-accent)', fontWeight: 600 },
  altBtnRow: { position: 'relative', display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 10 },
  urlForm: {
    position: 'absolute', top: '100%', left: '50%', transform: 'translateX(-50%)',
    display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10,
    width: 'min(520px, calc(100vw - 64px))', cursor: 'default',
  },
  urlRow: { display: 'flex', gap: 6 },
  urlInput: {
    flex: 1, minWidth: 0, padding: '5px 10px', borderRadius: 5,
    border: '1px solid var(--t-frame)', background: 'var(--t-canvas)',
    color: 'var(--t-text2)', fontSize: 12, fontFamily: 'inherit', outline: 'none',
  },
  urlHint: { fontSize: 11, color: 'var(--t-muted)', textAlign: 'center' },
  urlError: { fontSize: 12, color: 'var(--t-err)', lineHeight: 1.5, textAlign: 'center' },

  // JSON editor
  editorRoot: { display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', background: 'var(--t-bg)' },
  editorHeader: {
    display: 'flex', alignItems: 'center', gap: 10,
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
