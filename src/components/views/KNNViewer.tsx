import { ScatterChart } from './charts/FeaturePlots.tsx';
import { ModelHeader } from './ModelHeader.tsx';
import { formatNumber as fmt } from '../shared/formatNumber.ts';
// KNN node viewer.
// Shows props bar, class distribution (classification), and per-feature statistics.

import React from 'react';
import { ModelFeature } from './ModelFeature.tsx';
import { Distribution, Results, Meter, Value } from './ViewerControls.tsx';
import type { Node, OMLEModel, Attribute } from '@openmle/omle';
import { tensorToData } from '@openmle/omle';
import { tvTensor } from '../shared/tensorValue.ts';
import { useApp } from '../../App.tsx';

interface Props {
  node: Node;
  featureNames?: string[];
  featureTooltips?: string[];
  inputLabel?: string | null;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function getAttr(attrs: Attribute[], name: string): Attribute | undefined {
  return attrs.find(a => a.name === name);
}

function resolveAttrData(
  attr: Attribute | undefined,
  model: OMLEModel | null | undefined,
): { data: Float64Array; shape: number[] } | null {
  const tensor = tvTensor(attr, model);
  if (!tensor) return null;
  const { data, shape } = tensorToData(tensor);
  return { data: Float64Array.from(data as ArrayLike<number>, Number), shape: shape.length ? shape : [data.length] };
}

function fmtInt(v: number): string {
  return Number.isInteger(v) ? String(v) : fmt(v);
}

// ── Component ─────────────────────────────────────────────────────────────────

export function KNNViewer({ node, featureNames = [], featureTooltips, inputLabel }: Props) {
  const { state } = useApp();
  const { model } = state;

  const attrs = node.attributes ?? [];

  // Read scalar attributes
  const task         = getAttr(attrs, 'task')?.s ?? getAttr(attrs, 'task_type')?.s ?? 'regression';
  const metric       = getAttr(attrs, 'metric')?.s ?? 'euclidean';
  const weights      = getAttr(attrs, 'weights')?.s ?? 'uniform';
  const neighborMode = getAttr(attrs, 'neighbor_mode')?.s ?? 'knn';
  const k            = getAttr(attrs, 'n_neighbors')?.i ?? 5;
  const nClasses     = getAttr(attrs, 'n_classes')?.i ?? 2;
  const radius       = getAttr(attrs, 'radius')?.f64 ?? getAttr(attrs, 'radius')?.f32;

  // Resolve training tensors
  const featData = resolveAttrData(getAttr(attrs, 'train_features'), model);
  const targData = resolveAttrData(getAttr(attrs, 'train_targets'), model);

  const nInst  = featData?.shape[0] ?? 0;
  const nFeat  = featData?.shape[1] ?? 1;
  const trainX = featData?.data ?? null;
  const trainY = targData?.data ?? null;

  const isClassify  = task.endsWith('classification');
  const isRadius    = neighborMode === 'radius';

  // Props bar
  const propsBar: [string, string][] = [
    ['Task',       task],
    [isRadius ? 'Radius' : 'k',   isRadius ? fmt(radius ?? 1) : String(k)],
    ['Metric',     metric],
    ['Weights',    weights],
    ['Instances',  String(nInst)],
    ['Features',   String(nFeat)],
    ...(isClassify ? [['Classes', String(nClasses)] as [string, string]] : []),
    ...(inputLabel ? [['Input', inputLabel] as [string, string]] : []),
  ];

  // Per-class counts (classification only)
  const classCounts = React.useMemo(() => {
    if (!isClassify || !trainY) return null;
    const counts = new Map<number, number>();
    for (let i = 0; i < trainY.length; i++) {
      const c = Math.round(trainY[i]);
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => a[0] - b[0]);
  }, [isClassify, trainY]);


  // Per-feature statistics
  const featStats = React.useMemo(() => {
    if (!trainX || nInst === 0 || nFeat === 0) return null;
    return Array.from({ length: nFeat }, (_, fi) => {
      let mn = Infinity, mx = -Infinity, sum = 0;
      for (let r = 0; r < nInst; r++) {
        const v = trainX[r * nFeat + fi];
        if (v < mn) mn = v;
        if (v > mx) mx = v;
        sum += v;
      }
      const mean = sum / nInst;
      let varSum = 0;
      for (let r = 0; r < nInst; r++) {
        const d = trainX[r * nFeat + fi] - mean;
        varSum += d * d;
      }
      return { fi, name: featureNames[fi] ?? 'f' + fi, min: mn, max: mx, mean, std: Math.sqrt(varSum / nInst) };
    });
  }, [trainX, nInst, nFeat, featureNames]);

  const maxRange = featStats?.reduce((max, stat) => Math.max(max, stat.max - stat.min), 0) ?? 0;

  return (
    <section className="viewer" aria-label="Nearest neighbors">
      <ModelHeader kind="knn"
        chart={trainX && nFeat > 0 && <ScatterChart title="Training samples" names={featureNames} data={trainX} width={nFeat}
          groups={isClassify ? trainY ?? undefined : undefined} targets={!isClassify ? trainY ?? undefined : undefined} />} facts={propsBar} />

      <div className="tx-content">
        <div className="tx-formula">
          <code>prediction = {weights} {isClassify ? 'vote' : 'mean'} over {isRadius ? 'neighbors within radius' : 'k nearest neighbors'}</code>
        </div>
        {classCounts && <Distribution title="Training samples per class" items={classCounts.map(([cls, value]) => ({
          label: 'Class ' + fmtInt(cls), value, detail: String(value),
        }))} />}
        {featStats ? <>
          <div className="tx-section">Training feature statistics</div>
          <Results items={featStats} label="Search features" search={r => r.fi + ' ' + r.name}>
            {page => <table aria-label="Training feature statistics">
              <thead><tr><th>#</th><th>Feature</th>
                {['Min', 'Mean', 'Max', 'Std. dev.'].map(label => <th className="numeric" key={label}>{label}</th>)}
                <th>Range</th>
              </tr></thead>
              <tbody>{page.map(({ fi, name, min, mean, max, std }) => <tr key={fi}>
                <td className="model-index">{fi}</td>
                <ModelFeature index={fi} name={name} tip={featureTooltips?.[fi]} />
                {[min, mean, max, std].map((value, i) => <td key={i} className="numeric"><Value value={value} /></td>)}
                <td className="model-meter"><Meter value={max - min} max={maxRange} /></td>
              </tr>)}</tbody>
            </table>}
          </Results>
        </> : <p className="tx-empty">Training data tensors unavailable.</p>}
      </div>
    </section>
  );
}
