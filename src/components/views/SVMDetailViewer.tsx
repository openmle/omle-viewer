import { VectorChart } from './charts/FeaturePlots.tsx';
import { ModelHeader } from './ModelHeader.tsx';
import { formatNumber as fmt } from '../shared/formatNumber.ts';
// SVM detail viewer.
// Shows coefficients (linear SVM) or support vector stats (kernel SVM).

import React from 'react';
import type { SVM } from '@openmle/omle';
import { useApp } from '../../App.tsx';
import { LinearDetailViewer } from './LinearDetailViewer.tsx';
import { tvFloats, tvShape } from '../shared/tensorValue.ts';

interface Props {
  svm: SVM;
  featureNames?: string[];
  featureTooltips?: string[];
  inputLabel?: string | null;
}

export function SVMDetailViewer({ svm, featureNames, featureTooltips, inputLabel }: Props) {
  const { state: { model } } = useApp();
  if (svm.linear) {
    return (
      <LinearDetailViewer
        kind="svm"
        linear={{ ...svm.linear, task_type: svm.task_type, post_transform: svm.post_transform }}
        featureNames={featureNames}
        featureTooltips={featureTooltips}
        inputLabel={inputLabel}
      />
    );
  }

  const kern = svm.kernel;
  const kernelType = kern?.kernel_type ?? '—';
  // A multiclass kernel SVM with per-class support counts uses libsvm's one-vs-one layout.
  const strategy = svm.task_type !== 'MULTICLASS' ? '—'
    : (kern?.n_support?.length ?? 0) > 2 ? 'one-vs-one' : 'one-vs-rest';
  const svShape   = tvShape(kern?.support_vectors, model);
  const dualShape = tvShape(kern?.dual_coefficients, model);
  const totalSV   = svShape[0] ?? 0;
  const svFeats   = svShape[1] ?? 0;
  const nSupport  = kern?.n_support ?? [];

  const kernIntercData = tvFloats(kern?.intercept, model);

  const gammaVal  = kern?.gamma != null
    ? (typeof kern.gamma === 'object' ? (kern.gamma.float_value ?? kern.gamma.double_value ?? kern.gamma.int_value) : kern.gamma)
    : null;
  const coef0Val  = kern?.coef0 != null
    ? (typeof kern.coef0 === 'object' ? (kern.coef0.float_value ?? kern.coef0.double_value ?? kern.coef0.int_value) : kern.coef0)
    : null;

  return (
    <div style={s.root}>
      <ModelHeader kind="svm"
        chart={kern?.support_vectors && <VectorChart title="Support vectors" tensor={kern.support_vectors}
          counts={nSupport} names={featureNames ?? []} />} facts={[
        ['Task', svm.task_type],
        ['Variant', kern ? 'Kernel' : 'Unknown'],
        ['Strategy', strategy],
        ['Post-transform', svm.post_transform],
        ['Kernel', kernelType],
        ['Support vectors', kern ? totalSV : undefined],
        ['Features', kern ? svFeats : undefined],
        ['Input', inputLabel ?? undefined],
      ]} />

      {kern ? (
        <div style={s.kernelWrap}>
          {/* Kernel parameters */}
          <div style={s.section}>
            <div style={s.sectionTitle}>Kernel Parameters</div>
            <div style={s.paramGrid}>
              {[
                ['Kernel type', kernelType],
                ['Gamma',    gammaVal != null ? fmt(Number(gammaVal)) : `1/F = 1/${svFeats}`],
                ['Degree',   kern?.degree != null ? String(kern.degree) : '3'],
                ['Coef0',    coef0Val   != null ? fmt(Number(coef0Val)) : '0'],
              ].map(([k, v]) => (
                <div key={k} style={s.paramRow}>
                  <span style={s.paramKey}>{k}</span>
                  <span style={s.paramVal}>{v}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Support vector counts per class */}
          {nSupport.length > 0 && (
            <div style={s.section}>
              <div style={s.sectionTitle}>Support Vectors per Class</div>
              <div style={s.svBar}>
                {nSupport.map((count, ci) => {
                  const pct = totalSV > 0 ? count / totalSV : 0;
                  const hue = Math.round((ci / Math.max(nSupport.length, 1)) * 300);
                  return (
                    <div key={ci} style={{ ...s.svSegment, width: `${pct * 100}%`, background: `hsl(${hue},55%,var(--t-series-lightness, 55%))` }}>
                      {pct > 0.08 && <span style={s.svLabel}>c{ci}: {count}</span>}
                    </div>
                  );
                })}
              </div>
              <div style={s.svLegend}>
                {nSupport.map((count, ci) => {
                  const hue = Math.round((ci / Math.max(nSupport.length, 1)) * 300);
                  return (
                    <div key={ci} style={s.svLegendItem}>
                      <div style={{ ...s.svDot, background: `hsl(${hue},55%,var(--t-series-lightness, 55%))` }} />
                      <span>c{ci}: {count} SVs ({totalSV > 0 ? Math.round(count / totalSV * 100) : 0}%)</span>
                    </div>
                  );
                })}
                <div style={s.svLegendItem}>
                  <span style={{ color: 'var(--t-text4)' }}>Total: {totalSV}</span>
                </div>
              </div>
            </div>
          )}

          {/* Dual coefficients shape info */}
          {dualShape.length > 0 && (
            <div style={s.section}>
              <div style={s.sectionTitle}>Dual Coefficients</div>
              <div style={s.paramGrid}>
                <div style={s.paramRow}>
                  <span style={s.paramKey}>Shape</span>
                  <span style={s.paramVal}>[{dualShape.join(', ')}]</span>
                </div>
              </div>
            </div>
          )}

          {/* Intercepts */}
          {kernIntercData && kernIntercData.length > 0 && (
            <div style={s.section}>
              <div style={s.sectionTitle}>Intercept (bias)</div>
              <div style={s.interceptList}>
                {kernIntercData.map((v, i) => (
                  <span key={i} style={s.interceptChip}>
                    <span style={s.priorClass}>{kernIntercData.length > 1 ? `b${i}` : 'b'}</span>
                    {fmt(v)}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div style={s.noData}>No SVM implementation data available.</div>
      )}
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const s: Record<string, React.CSSProperties> = {
  root: { display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', background: 'var(--t-canvas)' },

  kernelWrap: { flex: 1, overflowY: 'auto', padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 16 },
  section: { display: 'flex', flexDirection: 'column', gap: 8 },
  sectionTitle: { fontSize: 10, color: 'var(--t-text4)', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 600 },

  paramGrid: { display: 'flex', flexDirection: 'column', gap: 4 },
  paramRow: { display: 'flex', gap: 12, alignItems: 'center' },
  paramKey: { fontSize: 11, color: 'var(--t-text3)', width: 100 },
  paramVal: { fontSize: 11, fontFamily: 'monospace', color: 'var(--t-text)' },

  svBar: { display: 'flex', height: 24, borderRadius: 4, overflow: 'hidden', border: '1px solid var(--t-border)' },
  svSegment: { display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'width 0.2s', overflow: 'hidden', minWidth: 0 },
  svLabel: { fontSize: 9, color: 'var(--t-on-accent)', fontWeight: 600, whiteSpace: 'nowrap', textShadow: '0 1px 2px rgba(0,0,0,0.4)' },
  svLegend: { display: 'flex', flexWrap: 'wrap', gap: 10 },
  svLegendItem: { display: 'flex', alignItems: 'center', gap: 5, fontSize: 10, color: 'var(--t-text3)', fontFamily: 'monospace' },
  svDot: { width: 8, height: 8, borderRadius: '50%', flexShrink: 0 },

  interceptList: {
    display: 'flex', flexWrap: 'wrap', gap: 6,
  },
  interceptChip: {
    fontSize: 10, fontFamily: 'monospace', color: 'var(--t-text2)',
    background: 'var(--t-chip)', border: '1px solid var(--t-trim)', borderRadius: 4, padding: '1px 6px',
    display: 'flex', gap: 5, alignItems: 'center',
  },
  priorClass: { color: 'var(--t-text4)', fontSize: 9 },

  noData: { padding: 24, color: 'var(--t-text4)', fontSize: 12, fontStyle: 'italic' },
};
