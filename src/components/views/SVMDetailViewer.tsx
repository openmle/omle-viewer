import { VectorChart } from './charts/FeaturePlots.tsx';
import { ModelHeader } from './ModelHeader.tsx';
import { formatNumber as fmt } from '../shared/formatNumber.ts';
// SVM detail viewer.
// Shows coefficients (linear SVM) or support vector stats (kernel SVM).

import { scalarToNumber } from '@openmle/omle';
import { Distribution } from './ViewerControls.tsx';
import { Parameters } from './ParameterTable.tsx';
import type { SVM } from '@openmle/omle';
import { useApp } from '../../App.tsx';
import { LinearDetailViewer } from './LinearDetailViewer.tsx';
import { tvShape } from '../shared/tensorValue.ts';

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
  const kernelType = kern?.kernel_type ?? 'RBF';
  // A multiclass kernel SVM with per-class support counts uses libsvm's one-vs-one layout.
  const strategy = svm.task_type !== 'MULTICLASS' ? '—'
    : (kern?.n_support?.length ?? 0) > 2 ? 'one-vs-one' : 'one-vs-rest';
  const svShape   = tvShape(kern?.support_vectors, model);
  const totalSV   = svShape[0] ?? 0;
  const svFeats   = svShape[1] ?? 0;
  const nSupport  = kern?.n_support ?? [];

  const gamma = kern?.gamma ? scalarToNumber(kern.gamma) : svFeats ? 1 / svFeats : undefined;
  const coef0 = kern?.coef0 ? scalarToNumber(kern.coef0) : 0;
  const formula = {
    LINEAR: 'K(x, v) = x · v', RBF: 'K(x, v) = exp(−γ × ‖x − v‖²)',
    POLY: 'K(x, v) = (γ × x · v + coef₀)^degree', SIGMOID: 'K(x, v) = tanh(γ × x · v + coef₀)',
    KERNEL_TYPE_UNSPECIFIED: '',
  }[kernelType];

  return (
    <section className="viewer" aria-label="Support vector machine">
      <ModelHeader kind="svm"
        chart={kern?.support_vectors && <VectorChart title="Support vectors" tensor={kern.support_vectors}
          counts={nSupport} names={featureNames ?? []} />} facts={[
        ['Task', svm.task_type],
        ['Variant', kern ? 'Kernel' : 'Unknown'],
        ['Strategy', strategy],
        ['Post-transform', svm.post_transform],
        ['Kernel', kern && kernelType],
        ['Gamma', kernelType !== 'LINEAR' && gamma != null ? fmt(gamma) : undefined],
        ['Degree', kernelType === 'POLY' ? kern?.degree ?? 3 : undefined],
        ['Coef0', kernelType === 'POLY' || kernelType === 'SIGMOID' ? fmt(coef0) : undefined],
        ['Support vectors', kern ? totalSV : undefined],
        ['Features', kern ? svFeats : undefined],
        ['Input', inputLabel ?? undefined],
      ]} />

      <div className="tx-content">
        {kern ? <>
          {formula && <div className="tx-formula"><code>{formula}</code><span>v = support vector</span></div>}
          <Distribution title="Support vectors per class" items={nSupport.map((value, i) => ({
            label: 'Class ' + i, value, detail: String(value),
          }))} />
          <Parameters names={featureNames ?? []} items={[
            { label: 'Support vectors', value: kern.support_vectors, columns: true },
            { label: 'Dual coefficients', value: kern.dual_coefficients },
            { label: 'Intercept', value: kern.intercept },
          ].filter(item => item.value)} />
        </> : <p className="tx-empty">No SVM implementation data available.</p>}
      </div>
    </section>
  );
}
