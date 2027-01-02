import React, { createContext, useContext, useReducer, useCallback, useRef, useState, useEffect } from 'react';
import { fromJSON, validate, validateInputs } from '@openmle/omle';
import type { AppState, Action, LogEntry } from './state.ts';
import { reducer, initialState } from './state.ts';
import { CenterPanel } from './components/CenterPanel.tsx';
import { ModelLinkPage } from './components/ModelLinkPage.tsx';
import { Inspector } from './components/Inspector.tsx';
import { BottomPanel } from './components/BottomPanel.tsx';
import { useRuntimeVerification } from './useRuntimeVerification.ts';
import { useIsNarrow } from './useIsNarrow.ts';
import { loadLayout, saveLayout, type Panel } from './layoutPreference.ts';
import { firstWarning, runForDebug } from './debugTrace.ts';
import { prettyJson } from './copyJson.ts';
import { fetchModelBytes, fileNameFromUrl, parseModelBytes } from './modelUrl.ts';

// Page query parameter naming a model link to load. Not "url": Vite's dev
// server reserves ?url (asset-URL imports) and rejects such page requests.
const MODEL_URL_PARAM = 'model';

// ── Context ───────────────────────────────────────────────────────────────────

interface AppContextValue {
  state: AppState;
  verification: ReturnType<typeof useRuntimeVerification>;
  dispatch: React.Dispatch<Action>;
  openFilePicker: () => void;
  loadFile: (file: File) => Promise<void>;
  loadUrl: (url: string) => Promise<string | null>;  // returns error message or null on success
  pendingUrl: string | null;
  cancelUrl: () => void;
  loadJson: (text: string) => string | null;  // returns error message or null on success
  runInference: (overrideJson?: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

// ── Root component ─────────────────────────────────────────────────────────────

export default function App({ initialModelJson, widgetMode = false }: {
  initialModelJson?: string;
  widgetMode?: boolean;
} = {}) {
  const [state, dispatch] = useReducer(reducer, initialState, initial => ({ ...initial, ...loadLayout() }));
  const verification = useRuntimeVerification(state.model, dispatch);

  const [notice, setNotice] = useState<{ message: string } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 6500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const addLog = useCallback((level: LogEntry['level'], message: string) => {
    setNotice(level === 'error' || level === 'warn' ? { message } : null);
    dispatch({ type: 'ADD_LOG', entry: { level, message } });
  }, []);

  // Load model passed in from the widget host (e.g. Jupyter)
  const lastWidgetJson = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (initialModelJson === lastWidgetJson.current) return;
    lastWidgetJson.current = initialModelJson;
    if (!initialModelJson) return;
    try {
      const model = fromJSON(initialModelJson);
      const validation = validate(model);
      const byteSize = new Blob([initialModelJson]).size;
      dispatch({ type: 'LOAD_MODEL', model, fileName: 'notebook-model', validation, fileSize: byteSize });
    } catch (e) {
      addLog('error', `Failed to load model: ${(e as Error).message}`);
    }
  // Re-run when the serialized model string changes (widget.update() call)

  }, [initialModelJson, addLog]);

  // Keep ?model= in the page address in sync with what's on screen: set for a
  // model loaded from a link, cleared for one from a local file, pasted JSON,
  // or a closed model, so a refresh or copied link never brings back a
  // different model than the one shown.
  const setModelParam = useCallback((value: string | null) => {
    if (widgetMode) return;
    const page = new URL(window.location.href);
    if (value) page.searchParams.set(MODEL_URL_PARAM, value);
    else if (page.searchParams.has(MODEL_URL_PARAM)) page.searchParams.delete(MODEL_URL_PARAM);
    else return;
    window.history.replaceState(null, '', page);
  }, [widgetMode]);

  // Parse model bytes from any source (file, URL) and load them.
  // Throws on parse failure; the caller decides how to report it.
  const loadBytes = useCallback((buf: ArrayBuffer, name: string) => {
    const { model, validation } = parseModelBytes(buf);
    dispatch({ type: 'LOAD_MODEL', model, fileName: name, validation, fileSize: buf.byteLength });
  }, []);

  const fileInput = useRef<HTMLInputElement>(null);
  const openFilePicker = () => fileInput.current?.click();
  const urlRequest = useRef<AbortController | null>(null);
  const [pendingUrl, setPendingUrl] = useState<string | null>(null);
  const cancelUrl = useCallback(() => {
    urlRequest.current?.abort();
    urlRequest.current = null;
    setPendingUrl(null);
  }, []);

  const loadFile = useCallback(async (file: File) => {
    cancelUrl();
    try {
      addLog('info', `Loading ${file.name}`);
      loadBytes(await file.arrayBuffer(), file.name);
      setModelParam(null);
    } catch (e) {
      addLog('error', `Failed to load ${file.name}: ${(e as Error).message}`);
    }
  }, [addLog, loadBytes, setModelParam, cancelUrl]);

  const loadUrl = useCallback(async (input: string): Promise<string | null> => {
    urlRequest.current?.abort();
    const request = new AbortController();
    urlRequest.current = request;
    setPendingUrl(input);
    try {
      addLog('info', `Fetching ${input}`);
      const { url, buf } = await fetchModelBytes(input, fetch, request.signal);
      if (request.signal.aborted) return null;
      loadBytes(buf, fileNameFromUrl(url));
      // Make the page link shareable: reopening it loads the same model.
      setModelParam(input.trim());
      return null;
    } catch (e) {
      if (request.signal.aborted) return null;
      const msg = (e as Error).message;
      addLog('error', `Failed to load ${input}: ${msg}`);
      return msg;
    } finally {
      if (urlRequest.current === request) {
        urlRequest.current = null;
        setPendingUrl(null);
      }
    }
  }, [addLog, loadBytes, setModelParam]);

  // Closing the model clears the link too. Only on a loaded → null transition:
  // at startup the model is null while the ?model= fetch is still in flight.
  const hadModel = useRef(false);
  useEffect(() => {
    if (state.model) hadModel.current = true;
    else if (hadModel.current) { hadModel.current = false; setModelParam(null); }
  }, [state.model, setModelParam]);

  // Decide before the first render so Welcome and its catalog never mount for a link.
  const [link, setLink] = useState<{ url: string; error?: string } | null>(() => {
    if (widgetMode || initialModelJson) return null;
    const url = new URLSearchParams(window.location.search).get(MODEL_URL_PARAM);
    return url === null ? null : { url };
  });
  useEffect(() => {
    if (!link || link.error) return;
    // Defer the request past StrictMode's initial setup/cleanup cycle.
    let active = true;
    const timer = window.setTimeout(async () => {
      const error = await loadUrl(link.url);
      if (active) setLink(error ? { url: link.url, error } : null);
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
      urlRequest.current?.abort();
    };
  }, [link, loadUrl]);

  const loadJson = useCallback((text: string): string | null => {
    try {
      const model = fromJSON(text);
      const validation = validate(model);
      const byteSize = new Blob([text]).size;
      dispatch({ type: 'LOAD_MODEL', model, fileName: 'model.json', validation, fileSize: byteSize, fileSizeEstimated: true });
      setModelParam(null);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  }, [setModelParam]);

  const runInference = useCallback((overrideJson?: string) => {
    const { model, inferenceInputJson } = state;
    if (!model) return;
    dispatch({ type: 'SET_RUNNING_INFERENCE', running: true });
    try {
      const rawInputs = JSON.parse(overrideJson ?? inferenceInputJson);

      const inputCheck = validateInputs(model, rawInputs);
      if (!inputCheck.valid) {
        const lines = inputCheck.issues.map(iss => `  • ${iss.message}`);
        const detail = `Payload validation failed — ${inputCheck.issues.length} issue${inputCheck.issues.length > 1 ? 's' : ''}:\n\n${lines.join('\n')}`;
        const missing = inputCheck.issues.filter(i => i.kind === 'missing').map(i => `"${i.name}"`);
        const logSummary = missing.length > 0
          ? `Payload validation failed: missing ${missing.join(', ')}`
          : `Payload validation failed: ${inputCheck.issues[0].message}`;
        dispatch({ type: 'INFERENCE_ERROR', message: detail });
        addLog('error', logSummary);
        return;
      }

      const { output, steps } = runForDebug(model, rawInputs, state.captureLimit);
      const warning = firstWarning(steps);
      const missing = model.outputs?.filter(out => !Object.prototype.hasOwnProperty.call(output, out.name));
      if (missing?.length) {
        const message = 'No result for ' + missing.map(out => out.name).join(', ') + (warning ? ' · ' + warning : '');
        dispatch({ type: 'INFERENCE_ERROR', message });
        addLog('error', message);
      } else {
        dispatch({ type: 'SET_INFERENCE_OUTPUT', json: prettyJson(output) });
        if (warning) addLog('warn', warning);
        else {
          const level = steps.some(step => step.children?.length) ? 'top-level ' : '';
          addLog('success', `Inference completed — ${steps.length} ${level}${steps.length === 1 ? 'step' : 'steps'}`);
        }
      }
      // A caught node error can still provide useful steps from this run.
      dispatch({ type: 'SET_INFERENCE_STEPS', steps });
    } catch (e) {
      const message = (e instanceof SyntaxError ? 'Invalid JSON' : 'Inference failed') + ' · ' + (e as Error).message;
      dispatch({ type: 'INFERENCE_ERROR', message });
      addLog('error', message);
    } finally {
      dispatch({ type: 'SET_RUNNING_INFERENCE', running: false });
    }
  }, [state, addLog]);

  if (link) return <ModelLinkPage url={link.url} error={link.error}
    onRetry={() => setLink({ url: link.url })}
    onBack={() => {
      cancelUrl();
      setNotice(null);
      setModelParam(null);
      setLink(null);
    }} />;

  return (
    <AppContext.Provider value={{ state, verification, dispatch, openFilePicker, loadFile, loadUrl, pendingUrl, cancelUrl, loadJson, runInference }}>
      <input ref={fileInput} type="file" hidden accept=".json,.omle" onChange={e => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = '';
        if (file) void loadFile(file);
      }} />
      <Layout widgetMode={widgetMode} />
      {notice && <div className="viewer-notice" role="alert">
        <span>{notice.message}</span>
        <button className="canvas-action" aria-label="Dismiss notification" onClick={() => setNotice(null)}>✕</button>
      </div>}
    </AppContext.Provider>
  );
}

// ── Canvas and panels ─────────────────────────────────────────────────────────

function Layout({ widgetMode = false }: { widgetMode?: boolean }) {
  const { state, dispatch } = useApp();
  const { graphDirection, panels, inspectorWidth, bottomHeight, bottomTab } = state;
  const [dragging, setDragging] = useState(false);
  const layout = useRef<HTMLDivElement>(null);

  // The toolbar can wrap when resizing the Inspector or opening a narrow viewer.
  useEffect(() => {
    const root = layout.current;
    const toolbar = root?.querySelector<HTMLElement>('.viewer-toolbar');
    if (!root || !toolbar || !state.model) return;
    const observer = new ResizeObserver(([entry]) => {
      const height = entry.borderBoxSize?.[0]?.blockSize ?? toolbar.offsetHeight;
      root.style.setProperty('--toolbar-height', height + 'px');
    });
    observer.observe(toolbar, { box: 'border-box' });
    return () => observer.disconnect();
  }, [state.model]);

  useEffect(() => {
    if (!dragging) saveLayout({ graphDirection, panels, inspectorWidth, bottomHeight, bottomTab });
  }, [dragging, graphDirection, panels, inspectorWidth, bottomHeight, bottomTab]);

  const startDrag = (panel: Panel) => (e: React.MouseEvent) => {
    e.preventDefault();
    setDragging(true);
    // CSS can shrink a restored panel to fit a smaller window. Start at its visible size.
    const handle = e.currentTarget;
    const element = handle.nextElementSibling;
    const { width, height } = element!.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const onMouseMove = (ev: MouseEvent) => {
      if (panel === 'bottom') dispatch({ type: 'RESIZE_BOTTOM', height: height + startY - ev.clientY });
      else dispatch({ type: 'RESIZE_INSPECTOR', width: width + startX - ev.clientX });
    };
    const onMouseUp = () => {
      setDragging(false);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('blur', onMouseUp);
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('blur', onMouseUp);
  };

  const isNarrow = useIsNarrow();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const hidePanels = maximized && !!state.model;
  // Leave panels mounted to retain form drafts, scroll positions and open sections.
  const hidden = (panel: Panel) => !state.model || hidePanels || !panels[panel]
    ? { display: 'none' } : undefined;
  const togglePanel = (panel: Panel) =>
    dispatch({ type: 'SET_PANEL_VISIBLE', panel, visible: !panels[panel] });
  const showInspector = () => {
    setMaximized(false);
    if (isNarrow) setDrawerOpen(true);
    else if (!panels.inspector) dispatch({ type: 'SET_PANEL_VISIBLE', panel: 'inspector', visible: true });
  };
  useEffect(() => { if (!state.model) setMaximized(false); }, [state.model]);
  // Reveal the editor or graph after either action in the mobile Inspector.
  useEffect(() => { setDrawerOpen(false); }, [state.showJsonEditor]);
  useEffect(() => {
    if (!isNarrow || state.verificationDebug || !state.model) setDrawerOpen(false);
  }, [isNarrow, state.verificationDebug, state.model]);

  const drawer = isNarrow && drawerOpen && !hidePanels;
  const inspector = isNarrow
    ? { ...styles.drawer, display: drawer ? 'flex' : 'none' }
    : { ...styles.inspector, width: inspectorWidth, ...hidden('inspector') };

  return (
    <div ref={layout} className={isNarrow && !widgetMode ? 'omle-root-mobile' : undefined}
      style={{ ...styles.root, height: widgetMode ? '100%' : isNarrow ? undefined : '100vh', width: '100%' }}>
      <div style={{ ...styles.centerColumn, minWidth: isNarrow ? 0 : 272 }}>
        {isNarrow && state.model && !hidePanels && (
          <div style={styles.mobileBar}>
            <button style={{ ...styles.mobileBtn, ...(panels.bottom ? styles.mobileBtnOn : null) }}
              aria-label="Toggle bottom panel" aria-expanded={panels.bottom}
              onClick={() => togglePanel('bottom')}>Bottom</button>
            <button style={{ ...styles.mobileBtn, ...(drawer ? styles.mobileBtnOn : null) }}
              aria-label="Toggle inspector" aria-expanded={drawer}
              onClick={() => setDrawerOpen(open => !open)}>Inspector ⓘ</button>
          </div>
        )}
        <div style={styles.centerPanel}>
          <CenterPanel key={state.model ? state.modelRevision : 'welcome'} maximized={hidePanels} narrow={isNarrow}
            onTogglePanel={togglePanel} onToggleMaximize={() => setMaximized(value => !value)}
            drawerOpen={drawer} showInspector={showInspector} />
        </div>
        {!isNarrow && <div style={{ ...styles.handleH, ...hidden('bottom') }} onMouseDown={startDrag('bottom')} />}
        <div style={{ ...styles.bottomPanel, height: isNarrow ? '38%' : bottomHeight, maxHeight: '60%', ...hidden('bottom') }}>
          <BottomPanel showInspector={showInspector} />
        </div>
      </div>
      {!isNarrow && <div style={{ ...styles.handleV, ...hidden('inspector') }} onMouseDown={startDrag('inspector')} />}
      {drawer && <div style={styles.scrim} onClick={() => setDrawerOpen(false)} />}
      <div style={inspector}>
        {state.model && <Inspector key={state.modelRevision} />}
      </div>
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const styles: Record<string, React.CSSProperties> = {
  root: {
    display: 'flex',
    flexDirection: 'row',
    height: '100vh',
    width: '100vw',
    overflow: 'hidden',
    background: 'var(--t-bg)',
    color: 'var(--t-text)',
    fontFamily: '"Inter", "Segoe UI", system-ui, sans-serif',
    fontSize: 13,
  },
  centerColumn: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    minWidth: 0,
  },
  centerPanel: {
    flex: 1,
    overflow: 'hidden',
    minHeight: 0,
  },
  bottomPanel: {
    flexShrink: 0,
    overflow: 'hidden',
    borderTop: '1px solid var(--t-border)',
  },
  inspector: {
    minWidth: 200,
    overflow: 'hidden',
    borderLeft: '1px solid var(--t-border)',
    display: 'flex',
    flexDirection: 'column',
  },
  handleV: {
    width: 4,
    flexShrink: 0,
    cursor: 'col-resize',
    background: 'transparent',
    transition: 'background 0.15s',
  },
  handleH: {
    height: 4,
    flexShrink: 0,
    cursor: 'row-resize',
    background: 'transparent',
  },

  // ── Narrow-viewport layout ────────────────────────────────────────────────
  mobileBar: {
    flexShrink: 0,
    display: 'flex',
    gap: 6,
    padding: '6px 8px',
    borderBottom: '1px solid var(--t-border)',
    background: 'var(--t-panel, var(--t-bg))',
  },
  mobileBtn: {
    flex: 1,
    // 36px keeps the tap target at a usable size on touch.
    minHeight: 36,
    background: 'var(--t-input)',
    border: '1px solid var(--t-frame)',
    borderRadius: 6,
    color: 'var(--t-text2)',
    fontSize: 12,
    fontWeight: 600,
    cursor: 'pointer',
  },
  mobileBtnOn: {
    background: 'var(--t-accent-bg)',
    borderColor: 'var(--t-accent)',
    color: 'var(--t-accent2)',
  },
  scrim: {
    position: 'fixed',
    inset: 0,
    background: 'rgba(0,0,0,0.45)',
    zIndex: 40,
  },
  drawer: {
    right: 0,
    borderLeft: '1px solid var(--t-border)',
    position: 'fixed',
    top: 0,
    bottom: 0,
    // Never full-bleed: the strip of scrim left showing is what tells you the
    // drawer is dismissible by tapping outside it.
    width: 'min(86vw, 340px)',
    zIndex: 41,
    background: 'var(--t-bg)',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    boxShadow: '0 0 24px rgba(0,0,0,0.35)',
  },
};
