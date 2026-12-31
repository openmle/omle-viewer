import { GaussianChart } from './charts/FeaturePlots.tsx';
import { CoefficientChart } from './charts/RankCharts.tsx';
import { ModelHeader } from './ModelHeader.tsx';
import { formatNumber as fmt } from '../shared/formatNumber.ts';
// Naive Bayes detail viewer.
// Shows class log-priors and per-feature parameters for all four NB variants.

import { useState } from 'react';
import { Distribution, Results, Value } from './ViewerControls.tsx';
import { ModelFeature } from './ModelFeature.tsx';
import { categoryRanges } from './modelData.ts';
import { useModelStep } from './useModelStep.ts';
import type { NaiveBayes } from '@openmle/omle';
import { useApp } from '../../App.tsx';
import { tvFloats, tvShape } from '../shared/tensorValue.ts';

interface Props {
  nb: NaiveBayes;
  featureNames?: string[];
  featureTooltips?: string[];
  inputLabel?: string | null;
}


export function NaiveBayesDetailViewer({ nb, featureNames = [], featureTooltips, inputLabel }: Props) {
  const { state } = useApp();
  const { model } = state;

  const priorData = tvFloats(nb.class_log_priors, model);
  const nClasses  = priorData?.length ?? 0;

  const variant = nb.gaussian ? 'Gaussian'
    : nb.multinomial  ? 'Multinomial'
    : nb.bernoulli    ? 'Bernoulli'
    : nb.categorical  ? 'Categorical'
    : 'Unknown';

  // ── Resolve per-variant tensors ───────────────────────────────────────────

  // Gaussian
  const gauss   = nb.gaussian;
  const gMeans  = tvFloats(gauss?.means, model);
  const gVars   = tvFloats(gauss?.variances, model);
  const gShape  = tvShape(gauss?.means, model);
  const nFeatG  = gShape.length >= 2 ? gShape[1] : (gShape[0] ?? 0);

  // Multinomial / Bernoulli — shape [nClasses, nFeatures]
  const flpTv   = nb.multinomial?.feature_log_prob ?? nb.bernoulli?.feature_log_prob;
  const flpData = tvFloats(flpTv, model);
  const flpShape = tvShape(flpTv, model);
  const nFeatF  = flpShape.length >= 2 ? flpShape[1] : (flpShape[0] ?? 0);

  // Categorical
  const cat     = nb.categorical;
  const catLP   = tvFloats(cat?.category_log_prob, model);
  const stride = catLP && nClasses ? catLP.length / nClasses : 0;
  const ranges = cat ? categoryRanges(cat, stride) : [];
  const nFeatures = gauss ? nFeatG : cat ? ranges.length : nFeatF;
  const [target, setTarget] = useState('');
  const step = useModelStep();
  const explain = step?.explain?.type === 'naive_bayes' ? step.explain : undefined;
  const inputs = new Map(explain?.featureContributions.map(c => [c.featureIndex, c]));
  const classes = target === '' ? Array.from({ length: nClasses }, (_, c) => c) : [Number(target)];
  const rows = Array.from({ length: nFeatures }, (_, i) => ({ i, name: featureNames[i] ?? 'f' + i }));
  const available = nClasses && nFeatures && (gauss ? gMeans && gVars : cat ? catLP : flpData);

  return (
    <section className="viewer" aria-label="Naive Bayes">
      <ModelHeader kind="naive_bayes"
        chart={gMeans && gVars && nFeatG > 0
          ? <GaussianChart means={gMeans} variances={gVars} width={nFeatG} names={featureNames} />
          : flpData && nFeatF > 0
          ? <CoefficientChart title="Feature log probabilities" data={flpData} width={nFeatF} names={featureNames} />
          : priorData && priorData.length > 0 && <CoefficientChart title="Class log priors" data={priorData} width={priorData.length}
            names={priorData.map((_, i) => 'Class ' + i)} />} facts={[
          ['Variant',  variant],
          ['Task',     nb.task_type ?? '—'],
          ['Classes',  nClasses > 0 ? String(nClasses) : '—'],
          ['Features', nFeatures > 0 ? String(nFeatures) : '—'],
          ...(inputLabel ? [['Input', inputLabel] as [string, string]] : []),
        ]} />

      <div className="tx-content">
        <div className="tx-formula"><code>class log score = log prior + Σ(feature log likelihood)</code></div>
        {priorData && <Distribution title="Class priors" items={priorData.map((lp, i) => ({
          label: 'Class ' + i, detail: 'log ' + fmt(lp), value: Math.exp(lp),
        }))} />}
        {available ? <Results items={rows} search={r => r.i + ' ' + r.name} label="Search features"
          controls={<select aria-label="Output class" value={target} onChange={e => setTarget(e.target.value)}>
            <option value="">All classes</option>
            {priorData?.map((_, c) => <option value={c} key={c}>Class {c}</option>)}
          </select>}>
          {page => <table aria-label="Class parameters">
            <thead><tr><th>#</th><th>Feature</th>{cat && <th>Category</th>}
              {explain && <th className="numeric">Input</th>}
              {classes.flatMap(c => (gauss ? ['mean', 'variance'] : ['log p']).map(label =>
                <th className="numeric" key={c + label}>Class {c} {label}</th>))}
            </tr></thead>
            <tbody>{page.flatMap(({ i, name }) => {
              const input = inputs.get(i)?.value;
              return Array.from({ length: ranges[i]?.count ?? 1 }, (_, k) => (
                <tr key={i + '-' + k}>
                  <td className="model-index">{i}</td>
                  <ModelFeature index={i} name={name} tip={featureTooltips?.[i]} />
                  {cat && <td>{k}</td>}
                  {explain && <td className="numeric tx-highlight"><Value value={input} /></td>}
                  {classes.flatMap(c => {
                    const j = c * nFeatures + i;
                    const values = gauss ? [gMeans?.[j], gVars?.[j]]
                      : [cat ? catLP?.[c * stride + ranges[i].start + k] : flpData?.[j]];
                    return values.map((value, idx) => <td key={c + '-' + idx} className="numeric"><Value value={value} /></td>);
                  })}
                </tr>
              ));
            })}</tbody>
          </table>}
        </Results> : <p className="tx-empty">Feature parameters unavailable.</p>}
      </div>
    </section>
  );
}
