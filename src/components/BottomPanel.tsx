import { FONT } from './typography.ts';
import React, { useState, useRef, useEffect } from 'react';
import { useApp } from '../App.tsx';
import type { Selection } from '../state.ts';
import { captureLimits } from '../debugTrace.ts';
import { generateSampleInput } from '../sampleGenerator.ts';
import { LiveInference, type Draft } from './LiveInference.tsx';
import { sampleJson } from '../inferenceForm.ts';
import { SampleToolbar } from './SampleToolbar.tsx';
import { CopyButton } from './shared/CopyButton.tsx';
import type { BottomTab } from '../layoutPreference.ts';

export function BottomPanel({ showInspector }: { showInspector: () => void }) {
  const { state, dispatch, runInference } = useApp();
  const { logs, model, verificationDebug, inferenceInputJson, inferenceOutputJson, isRunningInference } = state;
  const tab = state.bottomTab;
  const setTab = (tab: BottomTab) => dispatch({ type: 'SET_BOTTOM_TAB', tab });
  const [sampleIdx, setSampleIdx] = useState(0);
  const logListRef = useRef<HTMLDivElement>(null);

  function openLog(target: Selection) {
    // The tree view has a dedicated Inspector. Leave it to show model checks.
    const inTree = state.navHistory[state.navCursor].view.kind === 'tree';
    dispatch({ type: inTree ? 'LOCATE' : 'SET_SELECTION', selection: { ...target } });
    showInspector();
  }

  const [draft, setDraft] = useState<Draft>();
  const samples = model?.sample_inputs?.cases ?? [];
  function buildSampleJson(idx: number) {
    return model ? sampleJson(model, idx) : '{}';
  }

  useEffect(() => {
    setDraft(undefined);
    setSampleIdx(0);
  }, [model]);

  function replaceDebugInput(json: string) {
    dispatch({ type: 'REPLACE_DEBUG_INPUT', json });
  }

  function selectDebugSample(index: number) {
    const json = buildSampleJson(index);
    setSampleIdx(index);
    replaceDebugInput(json);
    runInference(json);
  }

  function openInDebug(json: string, sample: number) {
    setSampleIdx(sample);
    replaceDebugInput(json);
  }

  // Keep the newest log in view by scrolling the list itself. scrollIntoView
  // would also scroll every ancestor scrolling box, and when the viewer is
  // embedded in an iframe that includes the host page — so the playground
  // scrolled down to the viewer on load, before there was even a log to see.
  useEffect(() => {
    if (tab !== 'logs') return;
    const box = logListRef.current;
    box?.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
  }, [logs, tab]);

  return (
    <div style={styles.root}>
      <div style={styles.tabBar}>
        <TabBtn label="Logs" active={tab === 'logs'} badge={logs.length > 0 ? logs.length : undefined} onClick={() => setTab('logs')} />
        <TabBtn label="Inference" active={tab === 'inference'} onClick={() => setTab('inference')} />
        <TabBtn label="Debug" active={tab === 'debug'} onClick={() => setTab('debug')} />
        <div style={{ flex: 1 }} />
        {tab === 'logs' && (
          <button style={styles.clearBtn} onClick={() => dispatch({ type: 'CLEAR_LOGS' })}>
            Clear
          </button>
        )}
      </div>

      <div style={styles.content}>
        {tab === 'logs' && (
          <div ref={logListRef} style={styles.logList}>
            {logs.length === 0 && <span style={styles.empty}>No log entries</span>}
            {logs.map(({ id, level, timestamp, message, target }) => (
              <div key={id} style={{ ...styles.logEntry, ...logLevelStyle(level) }}>
                <span style={styles.logTime}>{timestamp.toLocaleTimeString()}</span>
                <span style={styles.logLevel} data-log-level={level}>{level.toUpperCase()}</span>
                {target ? (
                  <button className="log-link" style={styles.logMsg} onClick={() => openLog(target)}
                    title={`${message} · Show in Inspector`}>{message}</button>
                ) : <span style={styles.logMsg} title={message}>{message}</span>}
              </div>
            ))}
          </div>
        )}

        {tab === 'inference' && (model
          ? <LiveInference model={model} draft={draft} setDraft={setDraft} onDebug={openInDebug} />
          : <span style={styles.empty}>Open a model to run inference.</span>
        )}

        {tab === 'debug' && (
          <>
            <SampleToolbar samples={samples} index={sampleIdx} onSelect={selectDebugSample}
              source={verificationDebug && <>
                <span title="Verification inputs">Case {verificationDebug.index + 1}</span>
                {samples.length > 0 && <button title="Return to sample inputs"
                  onClick={() => replaceDebugInput(buildSampleJson(sampleIdx))}>Samples</button>}
              </>}
              onReset={() => dispatch({ type: 'REPLACE_DEBUG_INPUT',
                json: verificationDebug?.json ?? buildSampleJson(sampleIdx), verificationIndex: verificationDebug?.index })}>
              {model && captureLimits.length > 1 && <label className="capture-limit" title="Maximum values captured per tensor. Change and rerun to capture more.">
                Capture
                <select aria-label="Values per tensor" value={state.captureLimit}
                  onChange={e => dispatch({ type: 'SET_CAPTURE_LIMIT', limit: Number(e.target.value) })}>
                  {captureLimits.map(limit => <option key={limit}>{limit}</option>)}
                </select>
              </label>}
              {model && (
                <button title="Generate random sample input from model schema" aria-label="Generate"
                  onClick={() => replaceDebugInput(generateSampleInput(model))}>
                  ⚄<span className="generate-label"> Generate</span>
                </button>
              )}
              <button className="sample-primary" title="Run inference with the current JSON"
                disabled={!model || isRunningInference} onClick={() => runInference()}>
                {isRunningInference ? '…' : '▶ Run'}
              </button>
            </SampleToolbar>
            <div style={styles.debugLayout}>
              <div style={styles.debugCol}>
                <div style={styles.debugLabel}>
                  <label htmlFor="debug-input">Input JSON</label>
                  <CopyButton label="Copy Debug input JSON" disabled={!inferenceInputJson} getText={() => inferenceInputJson} />
                </div>
                <textarea
                  id="debug-input"
                  style={styles.jsonArea}
                  value={inferenceInputJson}
                  onChange={e => dispatch({ type: 'SET_INFERENCE_INPUT', json: e.target.value })}
                  spellCheck={false}
                  placeholder='{}'
                />
              </div>
              <div style={styles.debugCol}>
                <div style={styles.debugLabel}>
                  {state.inferenceError ? 'Run failed' : 'Output JSON'}
                  <CopyButton label="Copy Debug output" disabled={!inferenceOutputJson} getText={() => inferenceOutputJson ?? ''} />
                </div>
                <pre style={{ ...styles.outputArea, ...(state.inferenceError ? { color: 'var(--t-err)' } : {}) }}>
                  {state.inferenceError ?? inferenceOutputJson ?? (model ? 'Press ▶ Run to execute' : 'No model loaded')}
                </pre>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function TabBtn({ label, active, badge, onClick }: {
  label: string; active: boolean; badge?: number; onClick: () => void;
}) {
  return (
    <button
      style={{ ...styles.tab, ...(active ? styles.tabActive : {}) }}
      onClick={onClick}
    >
      {label}
      {badge !== undefined && <span style={styles.tabBadge}>{badge}</span>}
    </button>
  );
}

function logLevelStyle(level: string): React.CSSProperties {
  switch (level) {
    case 'error': return { color: 'var(--t-err)' };
    case 'warn': return { color: 'var(--t-warn)' };
    case 'success': return { color: 'var(--t-ok)' };
    default: return { color: 'var(--t-text3)' };
  }
}

const styles: Record<string, React.CSSProperties> = {
  root: { display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--t-bg)', overflow: 'hidden' },
  tabBar: {
    display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap',
    padding: '4px 8px 0', overflowX: 'auto',
    borderBottom: '1px solid var(--t-border)',
    flexShrink: 0,
  },
  tab: {
    background: 'none', border: 'none', borderBottom: '2px solid transparent',
    cursor: 'pointer', color: 'var(--t-text4)', fontSize: FONT.small, padding: '3px 8px 5px',
    display: 'flex', alignItems: 'center', gap: 5, fontWeight: 500,
  },
  tabActive: { color: 'var(--t-accent2)', borderBottom: '2px solid var(--t-accent)' },
  tabBadge: {
    fontSize: FONT.caption, background: 'var(--t-chip)', border: '1px solid var(--t-frame)',
    borderRadius: 8, padding: '1px 5px', color: 'var(--t-accent)',
  },
  clearBtn: {
    background: 'none', border: '1px solid var(--t-frame)', borderRadius: 4, cursor: 'pointer',
    color: 'var(--t-text4)', fontSize: FONT.caption, padding: '2px 8px',
  },
  content: { containerType: 'inline-size', flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' },
  logList: { flex: 1, overflowY: 'auto', padding: '4px 0', fontFamily: 'monospace', fontSize: FONT.small },
  logEntry: { display: 'flex', alignItems: 'baseline', gap: 8, padding: '2px 12px', lineHeight: 1.5 },
  logTime: { color: 'var(--t-muted)', flexShrink: 0, fontSize: FONT.caption },
  logLevel: { flexShrink: 0, fontWeight: 700, width: 56 },
  logMsg: { flex: 1, minWidth: 0, overflowWrap: 'anywhere' },
  empty: { color: 'var(--t-muted)', padding: '8px 14px', fontStyle: 'italic' },
  debugLayout: { flex: 1, display: 'flex', overflow: 'auto', gap: 10, padding: '5px 10px 8px' },
  debugCol: { flex: 1, minWidth: 0, minHeight: 64, display: 'flex', flexDirection: 'column', gap: 4 },
  debugLabel: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: FONT.small,
    color: 'var(--t-text4)', fontWeight: 700, letterSpacing: '0.06em' },
  jsonArea: {
    flex: 1, minHeight: 0, fontFamily: 'monospace', fontSize: FONT.small, background: 'var(--t-input)',
    border: '1px solid var(--t-frame)', borderRadius: 5, padding: 8, color: 'var(--t-accent2)',
    resize: 'none', outline: 'none',
  },
  outputArea: {
    flex: 1, minHeight: 0, fontFamily: 'monospace', fontSize: FONT.small, background: 'var(--t-input)',
    border: '1px solid var(--t-frame)', borderRadius: 5, padding: 8, color: 'var(--t-text2)',
    overflow: 'auto', margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
  },
};
