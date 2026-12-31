import { ScatterChart } from './charts/FeaturePlots.tsx';
import { ModelHeader } from './ModelHeader.tsx';
// Clustering model detail viewer.
// Shows centroid heatmap, GMM weights/variances, and inference-time distances.

import { useState } from 'react';
import { Distribution, Meter, Results, Value } from './ViewerControls.tsx';
import { ModelFeature } from './ModelFeature.tsx';
import { varianceAt } from './modelData.ts';
import type { Clustering } from '@openmle/omle';
import { useModelStep } from './useModelStep.ts';
import { cell } from '../../transformations.ts';
import { useApp } from '../../App.tsx';
import { useTheme } from '../../ThemeContext.tsx';
import { darkHeatColor } from '../shared/heatColor.ts';
import { tvFloats, tvShape } from '../shared/tensorValue.ts';

interface Props {
  clustering: Clustering;
  featureNames?: string[];
  featureTooltips?: string[];
  inputLabel?: string | null;
}


function lightHeatColor(t: number): string {
  // t in [0,1]: 0 = cool blue, 0.5 = neutral, 1 = warm red
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped < 0.5) {
    const a = (0.5 - clamped) * 2;
    return `rgba(80, 140, 255, ${(a * 0.45).toFixed(2)})`;
  } else {
    const a = (clamped - 0.5) * 2;
    return `rgba(255, 90, 70, ${(a * 0.45).toFixed(2)})`;
  }
}

export function ClusteringDetailViewer({ clustering, featureNames = [], featureTooltips, inputLabel }: Props) {
  const { state } = useApp();
  const { theme } = useTheme();
  const heatColor = theme === 'dark' ? darkHeatColor : lightHeatColor;
  const { model } = state;

  const isPrototype = !!clustering.prototype;
  const isGMM = !!clustering.gaussian_mixture;

  const variant = isPrototype ? 'Prototype (k-Means)' : isGMM ? 'Gaussian Mixture' : 'Unknown';
  const distMeasure = clustering.prototype?.distance_measure;
  const covType = clustering.gaussian_mixture?.covariance_type;

  // ── Centroid tensors ──────────────────────────────────────────────────────────
  const centersTv = clustering.prototype?.centers ?? clustering.gaussian_mixture?.means;
  const centersData = tvFloats(centersTv, model);
  const centersShape = tvShape(centersTv, model);
  const nClusters = centersShape[0] ?? 0;
  const nFeatures = centersShape[1] ?? 0;

  // GMM weights and variances
  const weightsData = tvFloats(clustering.gaussian_mixture?.weights, model);

  const covsData = tvFloats(clustering.gaussian_mixture?.covariances, model);
  const [variance, setVariance] = useState(false);

  // Cluster labels
  const rawLabels = clustering.prototype?.cluster_labels ?? clustering.gaussian_mixture?.component_labels;
  const clusterLabels: string[] = rawLabels?.map(s => {
    if (s.string_value !== undefined) return s.string_value;
    if (s.int_value !== undefined) return String(s.int_value);
    if (s.double_value !== undefined) return String(s.double_value);
    return '?';
  }) ?? [];

  const cname = (ci: number) => clusterLabels[ci] ?? (isGMM ? 'Component ' : 'Cluster ') + ci;
  const clusters = Array.from({ length: nClusters }, (_, i) => i);
  const rows = Array.from({ length: nFeatures }, (_, i) => ({ i, name: featureNames[i] ?? 'f' + i }));

  // ── Inference explain distances ───────────────────────────────────────────────
  const activeStep = useModelStep();
  const assignment = activeStep?.node.outputs?.[0];
  const assigned = activeStep && assignment && cell(activeStep.outputs[assignment.name], activeStep.row);
  const explain = activeStep?.explain?.type === 'clustering'
    ? activeStep.explain
    : null;
  const maxDist = explain?.distances.reduce((max, d) => Math.max(max, d.distance), 0) ?? 0;

  return (
    <section className="viewer" aria-label="Clustering">
      <ModelHeader kind="clustering"
        chart={centersData && nFeatures > 0 && <ScatterChart title={isGMM ? 'Component means' : 'Cluster centers'}
          data={centersData} width={nFeatures} labels={Array.from({ length: nClusters }, (_, i) => clusterLabels[i] ?? String(i))}
          names={featureNames} />} facts={[
          ['Variant', variant],
          ['Clusters', nClusters > 0 ? String(nClusters) : '—'],
          ['Features', nFeatures > 0 ? String(nFeatures) : '—'],
          ['Distance', distMeasure],
          ...(covType && covType !== 'COVARIANCE_TYPE_UNSPECIFIED' ? [['Covariance', covType] as [string, string]] : []),
          ...(inputLabel ? [['Input', inputLabel] as [string, string]] : []),
        ]} />

      <div className="tx-content">
        <div className="tx-formula"><code>{isGMM ? 'component score = mixture weight × Gaussian density'
          : 'cluster = nearest center'}</code></div>
        {weightsData && <Distribution title="Mixture weights" items={weightsData.map((value, i) => ({
          label: cname(i), value, selected: i === assigned,
        }))} />}
        {!!explain?.distances.length && <section>
          <div className="tx-section">Distances to centers <span>{explain.distanceMeasure}</span></div>
          <div className="model-split">{explain.distances.map(({ centroidIndex: i, distance }) => {
            const selected = i === assigned;
            return <div key={i} aria-current={selected || undefined}>
              <span><b>{selected && '✓ '}{cname(i)}</b><Value value={distance} /></span>
              <Meter value={distance} max={maxDist} />
            </div>;
          })}</div>
        </section>}
        {centersData && nFeatures && nClusters ? <>
          <div className="tx-section">{isGMM ? 'Component parameters' : 'Cluster centers'}
            <span>Low to high within each feature</span>
            <i className="heat-scale" style={{ background: 'linear-gradient(to right, ' + [0, .5, 1].map(heatColor).join(',') + ')' }} />
          </div>
          <Results items={rows} search={r => r.i + ' ' + r.name} label="Search features"
            controls={covsData && <>
              <button aria-pressed={!variance} onClick={() => setVariance(false)}>Means</button>
              <button aria-pressed={variance} onClick={() => setVariance(true)}>Variances</button>
            </>}>
            {page => <table aria-label={variance ? 'Component variances' : isGMM ? 'Component means' : 'Cluster centers'}>
              <thead><tr><th>#</th><th>Feature</th>{clusters.map(c => <th className="numeric" key={c}>
                {c === assigned && '✓ '}{cname(c)}
              </th>)}</tr></thead>
              <tbody>{page.map(({ i, name }) => {
                const values = clusters.map(c => variance && covsData ? varianceAt(covsData, covType, nFeatures, c, i)
                  : centersData[c * nFeatures + i]);
                const low = values.reduce((lo, x) => Math.min(lo, x), Infinity);
                const high = values.reduce((hi, x) => Math.max(hi, x), -Infinity);
                return <tr key={i}><td className="model-index">{i}</td>
                  <ModelFeature index={i} name={name} tip={featureTooltips?.[i]} />
                  {values.map((value, c) => <td key={c} className="numeric"
                    style={{ background: heatColor(high > low ? (value - low) / (high - low) : .5) }}>
                    <Value value={value} />
                  </td>)}
                </tr>;
              })}</tbody>
            </table>}
          </Results>
        </> : <p className="tx-empty">Cluster parameters unavailable.</p>}
      </div>
    </section>
  );
}
