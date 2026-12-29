import React, { createContext, useContext, useReducer, useCallback, useRef, useState, useEffect } from 'react';
import { fromJSON, fromProtoBinary, validate, validateInputs } from '@openmle/omle';
import type { AppState, Action, LogEntry } from './state.ts';
import { reducer, initialState } from './state.ts';
import { Sidebar } from './components/Sidebar.tsx';
import { CenterPanel } from './components/CenterPanel.tsx';
import { Inspector } from './components/Inspector.tsx';
import { BottomPanel } from './components/BottomPanel.tsx';
import { useRuntimeVerification } from './useRuntimeVerification.ts';
import { useIsNarrow } from './useIsNarrow.ts';
import { loadLayout, saveLayout, type Panel } from './layoutPreference.ts';
import { firstWarning, runForDebug } from './debugTrace.ts';
import { prettyJson } from './copyJson.ts';
import { fetchModelBytes, fileNameFromUrl, sniffFormat } from './modelUrl.ts';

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
    const model = sniffFormat(buf) === 'json'
      ? fromJSON(new TextDecoder().decode(buf))
      : fromProtoBinary(buf);
    const validation = validate(model);
    dispatch({ type: 'LOAD_MODEL', model, fileName: name, validation, fileSize: buf.byteLength });
  }, []);

  const fileInput = useRef<HTMLInputElement>(null);
  const openFilePicker = () => fileInput.current?.click();

  const loadFile = useCallback(async (file: File) => {
    try {
      addLog('info', `Loading ${file.name}…`);
      loadBytes(await file.arrayBuffer(), file.name);
      setModelParam(null);
    } catch (e) {
      addLog('error', `Failed to load ${file.name}: ${(e as Error).message}`);
    }
  }, [addLog, loadBytes, setModelParam]);

  const loadUrl = useCallback(async (input: string): Promise<string | null> => {
    try {
      addLog('info', `Fetching ${input}…`);
      const { url, buf } = await fetchModelBytes(input);
      loadBytes(buf, fileNameFromUrl(url));
      // Make the page link shareable: reopening it loads the same model.
      setModelParam(input.trim());
      return null;
    } catch (e) {
      const msg = (e as Error).message;
      addLog('error', `Failed to load ${input}: ${msg}`);
      return msg;
    }
  }, [addLog, loadBytes, setModelParam]);

  // Closing the model clears the link too. Only on a loaded → null transition:
  // at startup the model is null while the ?model= fetch is still in flight.
  const hadModel = useRef(false);
  useEffect(() => {
    if (state.model) hadModel.current = true;
    else if (hadModel.current) { hadModel.current = false; setModelParam(null); }
  }, [state.model, setModelParam]);

  // Load the model named by ?model= on startup, e.g. viewer.html?model=https://…/model.omle
  const urlParamLoaded = useRef(false);
  useEffect(() => {
    if (widgetMode || initialModelJson || urlParamLoaded.current) return;
    const param = new URLSearchParams(window.location.search).get(MODEL_URL_PARAM);
    if (!param) return;
    urlParamLoaded.current = true;  // StrictMode runs effects twice in dev
    void loadUrl(param);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  return (
    <AppContext.Provider value={{ state, verification, dispatch, openFilePicker, loadFile, loadUrl, loadJson, runInference }}>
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

// ── Four-panel layout ─────────────────────────────────────────────────────────

function Layout({ widgetMode = false }: { widgetMode?: boolean }) {
  const { state, dispatch } = useApp();
  const { panels, sidebarWidth, inspectorWidth, bottomHeight, bottomTab } = state;
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!dragging) saveLayout({ panels, sidebarWidth, inspectorWidth, bottomHeight, bottomTab });
  }, [dragging, panels, sidebarWidth, inspectorWidth, bottomHeight, bottomTab]);

  const startDrag = (panel: Panel) => (e: React.MouseEvent) => {
    e.preventDefault();
    setDragging(true);
    // CSS can shrink a restored panel to fit a smaller window. Start at its visible size.
    const handle = e.currentTarget;
    const element = panel === 'sidebar' ? handle.previousElementSibling : handle.nextElementSibling;
    const { width, height } = element!.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const onMouseMove = (ev: MouseEvent) => {
      if (panel === 'bottom') dispatch({ type: 'RESIZE_BOTTOM', height: height + startY - ev.clientY });
      else if (panel === 'sidebar') dispatch({ type: 'RESIZE_SIDEBAR', width: width + ev.clientX - startX });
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

  // Below the breakpoint the two side panels stop being columns and become
  // overlay drawers, closed by default, so the graph gets the whole width.
  const isNarrow = useIsNarrow();
  const [drawer, setDrawer] = useState<'sidebar' | 'inspector' | null>(null);
  const [maximized, setMaximized] = useState(false);
  const hidePanels = maximized && !!state.model;
  // Leave panels mounted to retain form drafts, scroll positions and open sections.
  // The welcome screen has no panel controls, so always expose its file picker.
  const hidden = (panel: Panel) => hidePanels || (state.model && !panels[panel])
    ? { display: 'none' } : undefined;
  const togglePanel = (panel: Panel) =>
    dispatch({ type: 'SET_PANEL_VISIBLE', panel, visible: !panels[panel] });
  const showInspector = () => {
    setMaximized(false);
    if (isNarrow) setDrawer('inspector');
    else if (!panels.inspector) dispatch({ type: 'SET_PANEL_VISIBLE', panel: 'inspector', visible: true });
  };
  const center = (
    <CenterPanel
      maximized={hidePanels}
      narrow={isNarrow}
      onTogglePanel={togglePanel}
      onToggleMaximize={() => setMaximized(value => !value)}
      drawerOpen={!!drawer}
      showInspector={showInspector}
    />
  );

  useEffect(() => { if (!state.model) setMaximized(false); }, [state.model]);

  useEffect(() => {
    if (state.verificationDebug) setDrawer(null);
  }, [state.verificationDebug]);

  // Leaving a drawer open while the window grows back would leave a panel
  // floating over the restored three-column layout.
  useEffect(() => { if (!isNarrow) setDrawer(null); }, [isNarrow]);

  if (isNarrow) {
    return (
      <div
        className={widgetMode ? undefined : 'omle-root-mobile'}
        style={{ ...styles.root, flexDirection: 'column', width: '100%',
                 ...(widgetMode ? { height: '100%' } : null) }}
      >
        <div style={{ ...styles.mobileBar, display: hidePanels ? 'none' : 'flex' }}>
          <button
            style={{ ...styles.mobileBtn, ...(drawer === 'sidebar' ? styles.mobileBtnOn : null) }}
            onClick={() => setDrawer(d => (d === 'sidebar' ? null : 'sidebar'))}
            aria-label="Toggle model outline"
            aria-expanded={drawer === 'sidebar'}
          >☰ Outline</button>
          {state.model && <button
            style={{ ...styles.mobileBtn, ...(panels.bottom ? styles.mobileBtnOn : null) }}
            aria-label="Toggle bottom panel"
            aria-expanded={panels.bottom}
            onClick={() => togglePanel('bottom')}
          >Bottom</button>}
          <button
            style={{ ...styles.mobileBtn, ...(drawer === 'inspector' ? styles.mobileBtnOn : null) }}
            onClick={() => setDrawer(d => (d === 'inspector' ? null : 'inspector'))}
            aria-label="Toggle inspector"
            aria-expanded={drawer === 'inspector'}
          >Inspector ⓘ</button>
        </div>

        <div key="center" style={styles.centerColumn}>
          <div style={styles.centerPanel}>
            {center}
          </div>
          {/* The drag handle is pointless on touch, so the bottom panel keeps a
              fixed share of the viewport rather than a pixel height that was
              chosen for a desktop window. */}
          <div style={{ ...styles.bottomPanel, height: '38%', ...hidden('bottom') }}>
            <BottomPanel showInspector={showInspector} />
          </div>
        </div>

        {drawer && (
          <>
            <div style={styles.scrim} onClick={() => setDrawer(null)} />
            <div
              style={{
                ...styles.drawer,
                ...(drawer === 'sidebar' ? { left: 0, borderRight: '1px solid var(--t-border)' }
                                         : { right: 0, borderLeft: '1px solid var(--t-border)' }),
              }}
            >
              {drawer === 'sidebar' ? <Sidebar /> : <Inspector />}
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div style={{ ...styles.root, height: widgetMode ? '100%' : '100vh', width: widgetMode ? '100%' : '100vw' }}>
      {/* Left sidebar */}
      <div style={{ ...styles.sidebar, width: sidebarWidth, ...hidden('sidebar') }}>
        <Sidebar showInspector={showInspector} />
      </div>

      {/* Sidebar resize handle */}
      <div
        style={{ ...styles.handleV, ...hidden('sidebar') }}
        onMouseDown={startDrag('sidebar')}
      />

      {/* Center + bottom */}
      <div key="center" style={{ ...styles.centerColumn, minWidth: 272 }}>
        <div style={styles.centerPanel}>
          {center}
        </div>

        {/* Bottom resize handle */}
        <div
          style={{ ...styles.handleH, ...hidden('bottom') }}
          onMouseDown={startDrag('bottom')}
        />

        <div style={{ ...styles.bottomPanel, height: bottomHeight, maxHeight: '60%', ...hidden('bottom') }}>
          <BottomPanel showInspector={showInspector} />
        </div>
      </div>

      {/* Inspector resize handle */}
      <div
        style={{ ...styles.handleV, ...hidden('inspector') }}
        onMouseDown={startDrag('inspector')}
      />

      {/* Right inspector */}
      <div style={{ ...styles.inspector, width: inspectorWidth, ...hidden('inspector') }}>
        <Inspector />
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
  sidebar: {
    minWidth: 180,
    overflow: 'hidden',
    borderRight: '1px solid var(--t-border)',
    display: 'flex',
    flexDirection: 'column',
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
