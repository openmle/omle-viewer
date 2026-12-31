import { SplitChart, CoefficientChart } from './charts/RankCharts.tsx';
import { VectorChart } from './charts/FeaturePlots.tsx';
import { ModelHeader } from './ModelHeader.tsx';
import { Parameters } from './ParameterTable.tsx';
import { scalarToNumber, type AnomalyDetection, type Node, type StepSnapshot, type Tree } from '@openmle/omle';
import { useApp } from '../../App.tsx';
import { detectorName, detectorParameters } from '../../anomalyDetection.ts';
import { IsolationSteps, IsolationSummary } from '../graph/explain/IsolationForestView.tsx';
import { useDetectorTrace } from './useDebugRow.ts';
import { useModelStep } from './useModelStep.ts';
import { tvFloats } from '../shared/tensorValue.ts';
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
    <div className="model-debug detector-debug">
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

export function AnomalyDetectionViewer({ node, detector, featureNames }: {
  node: Node; detector: AnomalyDetection; featureNames: string[];
}) {
  const step = useModelStep();
  const debug = useDetectorTrace(node, step);
  const { rows, row } = debug;
  const parameters = detectorParameters(detector);
  return (
    <section className="viewer detector-view" aria-label="Anomaly detection">
      <DetectorHeader ad={detector} names={featureNames} />
      {step && rows > 0 && <DebugResults step={step} row={row} onChange={next => debug.select(debug.index, next)} rows={rows} />}
      {detector.isolation_forest
        ? <Forest trees={detector.isolation_forest.trees ?? []} names={featureNames} debug={debug} />
        : <div className="tx-content"><Parameters items={parameters} names={featureNames} /></div>}
    </section>
  );
}
