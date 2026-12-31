import { useState } from 'react';
import type { LinearExplain, NaiveBayesExplain } from '@openmle/omle';
import { display } from '../../../calculation.ts';
import { BreakdownHeader, ExplanationList, Metric, ValueBar } from './ExplanationParts.tsx';

export function FeatureBreakdown({ explain, names, projection }: {
  explain: LinearExplain | NaiveBayesExplain; names: string[]; projection: boolean;
}) {
  const [selected, setSelected] = useState<number>();
  const linear = explain.type === 'linear';
  const scores = linear ? explain.rawScores : explain.classLogScores;
  const winner = scores.reduce((best, score, i) => score > scores[best] ? i : best, 0);
  const index = selected !== undefined && selected < scores.length ? selected : projection ? 0 : winner;
  const axis = projection ? 'Component' : 'Class';
  const contributions = linear ? explain.contributions : explain.featureContributions;
  const features = contributions.map(f => ({
    featureIndex: f.featureIndex, name: f.name, value: f.value,
    weight: 'coefficients' in f ? f.coefficients[index] : undefined,
    amount: 'contributions' in f ? f.contributions[index] : f.logLikelihoods[index],
  }));
  features.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  const max = features.reduce((m, f) => Number.isFinite(f.amount) ? Math.max(m, Math.abs(f.amount)) : m, 0);

  return <>
    <BreakdownHeader title={linear ? 'Feature contributions' : 'Log likelihoods'}>
      {scores.length > 1 && <select aria-label={projection ? 'Explanation component' : 'Explanation class'}
        value={index} onChange={e => setSelected(Number(e.target.value))}>
        {scores.map((_, i) => <option key={i} value={i}>{axis} {i}{!linear && i === winner ? ' · winner' : ''}</option>)}
      </select>}
    </BreakdownHeader>
    <div className="calc-metrics">
      {linear ? <>
        <Metric label="Intercept" value={explain.intercept[index]} />
        <Metric label={projection ? 'Output' : 'Raw score'} value={scores[index]} />
        {explain.finalScores[index] !== scores[index] && <Metric label="Final score" value={explain.finalScores[index]} />}
      </> : <>
        <span>{explain.variant}</span>
        <Metric label="Log prior" value={explain.logPriors[index]} />
        <Metric label="Log score" value={scores[index]} />
      </>}
    </div>
    <ExplanationList items={features} label="features">
      {f => <li key={f.featureIndex}>
        <div className="calc-name">
          <code>{names[f.featureIndex] ?? f.name}</code>
          <ValueBar value={f.amount} max={max} />
        </div>
        <div className="calc-line">
          <span title={String(f.value)}>{display(f.value)}{linear && <> × <span title={String(f.weight)}>{display(f.weight)}</span></>}</span>
          <b title={String(f.amount)}>→ {display(f.amount)}</b>
        </div>
      </li>}
    </ExplanationList>
  </>;
}
