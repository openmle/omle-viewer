import { useState } from 'react';
import { useApp } from '../../App.tsx';
import { totalInferenceMs, verificationInputJson, type CaseResult, type OutputDiff } from '../../runtimeVerification.ts';
import { formatDuration } from '../shared/formatDuration.ts';
import './VerificationView.css';

const statuses = {
  pass: { icon: '✓', label: 'Passed', color: 'var(--t-ok)' },
  fail: { icon: '✕', label: 'Failed', color: 'var(--t-err)' },
  error: { icon: '!', label: 'Error', color: 'var(--t-warn)' },
  pending: { icon: '…', label: 'Checking', color: 'var(--t-muted)' },
};

export function VerificationIcon({ result }: { result?: CaseResult }) {
  const status = statuses[result?.status ?? 'pending'];
  return <span style={{ color: status.color, fontWeight: 700 }} role="img" aria-label={status.label} title={status.label}>{status.icon}</span>;
}

export function VerificationView({ index }: { index?: number }) {
  const { state: { model }, dispatch, verification: { results, running, rerun } } = useApp();
  const cases = model?.verification?.cases;
  if (!cases?.length) return null;

  const failed = results.filter(r => r.status === 'fail').length;
  const errors = results.filter(r => r.status === 'error').length;
  const selected = index != null ? results[index] : undefined;
  const status = selected?.status ?? (running ? 'pending' : failed ? 'fail' : errors ? 'error' : 'pass');
  const { icon, label, color } = statuses[status];
  const counts = [
    failed && `${failed}/${cases.length} failed`,
    errors && `${errors} error${errors === 1 ? '' : 's'}`,
  ].filter(Boolean).join(' · ');
  const summary = selected ? label
    : running ? `Checking ${results.length}/${cases.length} cases…`
    : counts || `Passed · ${cases.length}/${cases.length} ${cases.length === 1 ? 'case' : 'cases'}`;

  return (
    <div className="runtime-report" data-inspector-section="verification" tabIndex={-1}>
      <div className="runtime-heading">
        <span title="Checks the JavaScript runtime against the expected outputs stored in the model">
          Verification
        </span>
        <button disabled={running} onClick={rerun} title="Re-run all verification cases" aria-label="Re-run verification">↻</button>
      </div>
      <div className="runtime-status" role="status">
        <span style={{ color }}>{icon} {summary}</span>
        {index == null && cases.length > 1 && !running && <Duration ms={totalInferenceMs(results)} total />}
      </div>
      {index == null ? cases.map((vc, i) => {
        const result = results[i];
        const name = vc.description || `Case ${i + 1}`;
        return (
          <div key={i} className="runtime-case">
            <div className="runtime-row">
              <VerificationIcon result={result} />
              <button className="runtime-link" title={`Inspect verification case ${i + 1} · ${name}`}
                onClick={() => dispatch({ type: 'SET_SELECTION', selection: { kind: 'verification', id: String(i), index: i } })}>
                {name}
              </button>
              {result && <Duration ms={result.durationMs} />}
            </div>
            {result && result.status !== 'pass' && <CaseDetails index={i} result={result} />}
          </div>
        );
      }) : selected && selected.status !== 'pass' && <CaseDetails index={index} result={selected} />}
    </div>
  );
}

function Duration({ ms, total = false }: { ms: number | null; total?: boolean }) {
  const title = ms == null ? 'Inference did not start' : total ? 'Total inference time' : 'Inference time';
  return <span className="runtime-duration" title={title}>{ms == null ? '—' : formatDuration(ms)}</span>;
}

function CaseDetails({ index, result }: { index: number; result: Exclude<CaseResult, { status: 'pass' }> }) {
  const { state: { model }, dispatch } = useApp();
  const vc = model?.verification?.cases?.[index];
  if (!model || !vc) return null;
  const openDebug = () => dispatch({
    type: 'REPLACE_DEBUG_INPUT', json: verificationInputJson(model, vc), verificationIndex: index,
  });
  return (
    <details open className="runtime-details">
      <summary>{result.status === 'error' ? 'Verification error' : 'Output differences'}</summary>
      {result.status === 'error'
        ? <div className="runtime-error">{result.message}</div>
        : result.diffs.map(diff => <OutputDetails key={diff.name} diff={diff} />)}
      {(result.status === 'fail' || result.canDebug) && (
        <button onClick={openDebug} title="Load these verification inputs in the Debug editor">Open in Debug</button>
      )}
    </details>
  );
}

function format(value: unknown) {
  if (typeof value === 'string') return JSON.stringify(value);
  return String(value);
}

function OutputDetails({ diff }: { diff: OutputDiff }) {
  const [visible, setVisible] = useState(4);
  const { name, shape, mismatches, problem, actualData } = diff;
  const width = Math.max(1, shape.slice(1).reduce((n, d) => n * d, 1));
  return (
    <div className="runtime-diff">
      <code>{name}</code>
      {problem && <div>{problem}</div>}
      {actualData && (
        <div className="runtime-cell">
          Actual <code className="runtime-actual">[{Array.from(actualData.slice(0, visible) as Iterable<unknown>, format).join(', ')}{actualData.length > visible && ', …'}]</code>
          {actualData.length > visible && <button onClick={() => setVisible(v => v + 20)}>Show more values</button>}
        </div>
      )}
      {mismatches.slice(0, visible).map(({ index, actual, expected, error, tolerance }) => (
        <div className="runtime-cell" key={index}>
          <div>Row {Math.floor(index / width) + 1}{width > 1 && ` · Column ${index % width + 1}`}</div>
          <dl>
            <dt>Expected</dt><dd title={String(expected)}>{format(expected)}</dd>
            <dt>Actual</dt><dd className="runtime-actual" title={String(actual)}>{format(actual)}</dd>
            {error != null && tolerance != null && <>
              <dt>Abs. error</dt><dd title={String(error)}>{Number(error.toPrecision(6))}</dd>
              <dt>Allowed error</dt><dd title={String(tolerance)}>{Number(tolerance.toPrecision(6))}</dd>
            </>}
          </dl>
        </div>
      ))}
      {mismatches.length > visible && (
        <button onClick={() => setVisible(v => v + 20)}>Show more ({mismatches.length - visible} remaining)</button>
      )}
    </div>
  );
}
