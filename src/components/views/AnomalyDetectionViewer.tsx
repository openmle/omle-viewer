import { SplitChart, CoefficientChart } from './charts/RankCharts.tsx';
import { VectorChart } from './charts/FeaturePlots.tsx';
import { ModelHeader } from './ModelHeader.tsx';
import { useMemo, useState } from 'react';
import { scalarToNumber, tensorToData, type AnomalyDetection, type Node, type StepSnapshot, type Tree } from '@openmle/omle';
import { useApp } from '../../App.tsx';
import { detectorName, detectorParameters } from '../../anomalyDetection.ts';
import { IsolationSteps, IsolationSummary } from '../graph/explain/IsolationForestView.tsx';
import { useDetectorTrace } from './useDebugRow.ts';
import { useModelStep } from './useModelStep.ts';
import { tvTensor, tvFloats } from '../shared/tensorValue.ts';
import { TreeViewer } from './TreeViewer.tsx';
import './AnomalyDetectionViewer.css';

function fmt(n: number) {
  return Number.isFinite(n) ? String(Number(n.toPrecision(6))) : '—';
}

function DetectorHeader({ ad, names }: { ad: AnomalyDetection; names: string[] }) {
  const { state: { model } } = useApp();
  const forest = ad.isolation_forest;
  const lof = ad.local_outlier_factor;
  const kernel = ad.one_class_svm?.kernel_svm;
  const body = forest ?? ad.one_class_svm ?? ad.linear_one_class_svm ?? lof ?? ad.elliptic_envelope;
  const facts: [string, string | number | undefined][] = [
    ['Trees', forest?.trees?.length], ['Max samples', forest?.max_samples],
    ['Neighbors', lof?.n_neighbors], ['Metric', lof?.metric],
    ...Object.entries(lof?.metric_params ?? {}),
    ['Kernel', kernel?.kernel_type], ['Degree', kernel?.degree],
    ['Gamma', kernel?.gamma && fmt(scalarToNumber(kernel.gamma))],
    ['Coef0', kernel?.coef0 && fmt(scalarToNumber(kernel.coef0))],
    ['Threshold', ad.threshold && fmt(scalarToNumber(ad.threshold))],
  ];
  if (body?.offset && (!ad.threshold || scalarToNumber(body.offset) !== scalarToNumber(ad.threshold))) {
    facts.push(['Offset', fmt(scalarToNumber(body.offset))]);
  }
  if (ad.raw_score_polarity === 'LOWER_MORE_ABNORMAL') facts.push(['More anomalous', 'Lower scores']);
  if (ad.raw_score_polarity === 'HIGHER_MORE_ABNORMAL') facts.push(['More anomalous', 'Higher scores']);
  const badge = ad.mode === 'OUTLIER_DETECTION' ? 'Outlier detection'
    : ad.mode === 'NOVELTY_DETECTION' ? 'Novelty detection' : undefined;
  const vector = tvFloats(ad.linear_one_class_svm?.coefficients ?? ad.elliptic_envelope?.location, model);
  const chart = forest?.trees?.length ? <SplitChart trees={forest.trees} names={names} />
    : kernel?.support_vectors ? <VectorChart title="Support vectors" tensor={kernel.support_vectors} names={names} />
    : lof?.reference_samples ? <VectorChart title="Reference samples" tensor={lof.reference_samples} names={names} />
    : vector?.length ? <CoefficientChart title={ad.elliptic_envelope ? 'Location' : 'Feature coefficients'}
        data={vector} width={vector.length} names={names} /> : null;
  return <ModelHeader kind="anomaly_detection" chart={chart} title={detectorName(ad)} badge={badge} facts={facts} />;
}

function DebugResults({ step, row, onChange, rows }: {
  step: StepSnapshot; row: number; onChange: (row: number) => void; rows: number;
}) {
  return (
    <div className="detector-debug">
      <strong>Debug</strong>
      {rows > 1 && (
        <select aria-label="Debug row" value={row} onChange={e => onChange(Number(e.target.value))}>
          {Array.from({ length: rows }, (_, i) => <option key={i} value={i}>Row {i + 1}</option>)}
        </select>
      )}
      {Object.entries(step.outputs).map(([name, t]) => {
        const value = t.data?.[row];
        if (name === 'prediction' && (value === 1 || value === -1)) {
          return <b key={name} className={value === 1 ? 'detector-inlier' : 'detector-outlier'}>
            {value === 1 ? 'Inlier (+1)' : 'Outlier (−1)'}
          </b>;
        }
        return <span key={name}>{name} <b title={String(value ?? '')}>{typeof value === 'number' ? fmt(value) : value == null ? '—' : String(value)}</b></span>;
      })}
    </div>
  );
}

function Forest({ trees, names, debug }: {
  trees: Tree[]; names: string[]; debug: ReturnType<typeof useDetectorTrace>;
}) {
  const { index, select, trace } = debug;
  const tree = trees[index];
  const start = Math.floor(index / 64) * 64;
  const visible = trees.slice(start, start + 64);
  const paths = trace?.paths.slice(start, start + 64);
  if (!tree) return <p>This forest contains no trees.</p>;
  const path = paths?.[index - start];
  const lengths = paths?.flatMap(p => p ? [p.length] : []);
  const sizes = lengths?.length === visible.length ? lengths : visible.map(t => t.num_nodes ?? t.node_kind?.length ?? 0);
  const max = Math.max(1, ...sizes);
  const count = tree.num_nodes ?? tree.node_kind?.length ?? 0;
  const label = sizes === lengths ? 'Adjusted path length' : 'Nodes per tree';
  return (
    <>
      {trace ? <IsolationSummary trace={trace} showCalculation /> : debug.rows > 0 &&
        <div className="iso-note">A complete numeric input row is needed to trace this forest.</div>}
      <div className="detector-forest">
        <div className="detector-controls">
          <strong>{label}</strong>
          <span>{start + 1}–{start + visible.length} of {trees.length}</span>
          <button aria-label="Previous tree" disabled={!index} onClick={() => select(index - 1)}>‹</button>
          <select aria-label="Select isolation tree" value={index} onChange={e => select(Number(e.target.value))}>
            {trees.map((_, i) => <option key={i} value={i}>Tree #{i}</option>)}
          </select>
          <button aria-label="Next tree" disabled={index === trees.length - 1} onClick={() => select(index + 1)}>›</button>
        </div>
        <div className="detector-bars" role="group" aria-label={label}>
          {sizes.map((value, i) => (
            <button key={i} aria-pressed={i + start === index} onClick={() => select(i + start)}
              title={'Tree #' + (i + start) + ' · ' + label + ' ' + fmt(value)}>
              <span style={{ height: Math.max(2, 100 * value / max) + '%' }} />
            </button>
          ))}
        </div>
        <div className="detector-caption">
          <b>{count} nodes</b>
          {path ? <span>Leaf #{path.leaf} · Adjusted path length <b>{fmt(path.length)}</b></span>
            : <span>{trace ? 'Path unavailable for this tree.' : 'Leaf values give the adjusted path length.'}</span>}
        </div>
        {path && <details className="detector-path">
          <summary>Decision path · {path.splits.length} splits</summary>
          <IsolationSteps path={path} names={names} />
        </details>}
      </div>
      <div className="detector-tree">
        {tree.node_kind?.length
          ? <TreeViewer key={index} tree={tree} treeIndex={index} featureNames={names} isolation={{ path: path?.path }} />
          : <p>Tree structure unavailable.</p>}
      </div>
    </>
  );
}

type Parameter = ReturnType<typeof detectorParameters>[number];

function ParameterTable({ parameter, names }: { parameter: Parameter; names: string[] }) {
  const { state: { model } } = useApp();
  const [page, setPage] = useState(0);
  const [columnPage, setColumnPage] = useState(0);
  const tensor = tvTensor(parameter.value, model);
  const values = useMemo(() => tensor && tensorToData(tensor), [tensor]);
  const max = useMemo(() => {
    let limit = 0;
    if (values) for (const x of values.data) if (Number.isFinite(x)) limit = Math.max(limit, Math.abs(Number(x)));
    return limit || 1;
  }, [values]);
  if (!values?.data.length) return <p>No dense values available for {parameter.label.toLowerCase()}.</p>;
  const { shape, data } = values;
  const width = !parameter.vector && shape.length === 2 ? shape[1] : 1;
  if (width < 1 || data.length % width) return <p>Invalid parameter dimensions.</p>;
  const height = data.length / width;
  const feature = (i: number) => names[i] ?? 'f' + i;
  const rows = Array.from({ length: Math.min(50, height - page * 50) }, (_, i) => page * 50 + i);
  const columns = Array.from({ length: Math.min(32, width - columnPage * 32) }, (_, i) => columnPage * 32 + i);
  const rowLabels = parameter.vector || parameter.rows;
  return (
    <>
      <div className="detector-controls detector-dimensions">
        <strong>{shape.join(' × ') || 'Scalar'}</strong>
        {height > 50 && <><button disabled={!page} onClick={() => setPage(page - 1)}>Previous rows</button>
          <span>{rows[0]+1}–{rows[rows.length-1]+1} of {height}</span>
          <button disabled={rows[rows.length-1] === height - 1} onClick={() => setPage(page + 1)}>Next rows</button></>}
        {width > 32 && <><button disabled={!columnPage} onClick={() => setColumnPage(columnPage - 1)}>Previous columns</button>
          <span>{columns[0]+1}–{columns[columns.length-1]+1} of {width}</span>
          <button disabled={columns[columns.length-1] === width - 1} onClick={() => setColumnPage(columnPage + 1)}>Next columns</button></>}
      </div>
      <div className="detector-matrix">
        <table aria-label={parameter.label}>
          <thead><tr><th>{rowLabels ? 'Feature' : 'Row'}</th>
            {columns.map(c => <th key={c}>{parameter.columns ? feature(c) : width === 1 ? 'Value' : '#' + c}</th>)}
          </tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r}><th scope="row">{rowLabels ? feature(r) : r + 1}</th>
              {columns.map(c => {
                const value = Number(data[r * width + c]);
                const color = value < 0 ? 'var(--t-accent)' : 'var(--t-err)';
                const background = 'color-mix(in srgb, ' + color + ' ' + (Math.abs(value) / max * 30) + '%, var(--t-surface))';
                return <td key={c} title={String(value)} style={{ background }}>{fmt(value)}</td>;
              })}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}

export function AnomalyDetectionViewer({ node, detector, featureNames }: {
  node: Node; detector: AnomalyDetection; featureNames: string[];
}) {
  const [selection, setSelection] = useState(0);
  const step = useModelStep();
  const debug = useDetectorTrace(node, step);
  const { rows, row } = debug;
  const parameters = detectorParameters(detector);
  return (
    <section className="detector-view" aria-label="Anomaly detection">
      <DetectorHeader ad={detector} names={featureNames} />
      {step && rows > 0 && <DebugResults step={step} row={row} onChange={next => debug.select(debug.index, next)} rows={rows} />}
      {detector.isolation_forest
        ? <Forest trees={detector.isolation_forest.trees ?? []} names={featureNames} debug={debug} />
        : parameters[selection] ? (
          <>
            <div className="detector-tabs">
              {parameters.map(({ label }, i) => (
                <button key={label} aria-pressed={i === selection} onClick={() => setSelection(i)}>{label}</button>
              ))}
            </div>
            <ParameterTable key={selection} parameter={parameters[selection]} names={featureNames} />
          </>
        ) : <p>No detector parameters available.</p>}
    </section>
  );
}
