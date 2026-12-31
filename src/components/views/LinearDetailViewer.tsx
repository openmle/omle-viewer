import { useState } from 'react';
import type { Linear } from '@openmle/omle';
import { useApp } from '../../App.tsx';
import { tvFloats, tvShape } from '../shared/tensorValue.ts';
import { CoefficientChart } from './charts/RankCharts.tsx';
import { ModelHeader } from './ModelHeader.tsx';
import { ModelFeature } from './ModelFeature.tsx';
import { Meter, Results, Value, fmt } from './ViewerControls.tsx';
import { useModelStep } from './useModelStep.ts';

interface Props {
  kind?: 'linear' | 'svm';
  linear: Linear;
  featureNames?: string[];
  featureTooltips?: string[];
  inputLabel?: string | null;
}

export function LinearDetailViewer({ kind = 'linear', linear, featureNames = [], featureTooltips, inputLabel }: Props) {
  const { state: { model } } = useApp();
  const [sort, setSort] = useState('');
  const [target, setTarget] = useState('');
  const coef = tvFloats(linear.coefficients, model);
  const bias = tvFloats(linear.intercept, model);
  const shape = tvShape(linear.coefficients, model);
  const width = shape[shape.length - 1] ?? 0;
  const classes = shape.length > 1 ? shape[0] : 1;
  const step = useModelStep();
  const explain = step?.explain?.type === 'linear' ? step.explain : undefined;
  const inputs = new Map(explain?.contributions.map(c => [c.featureIndex, c]));
  const columns = target === '' ? Array.from({ length: classes }, (_, i) => i) : [Number(target)];
  const single = columns.length === 1;
  const contribution = !!explain && single;
  const rows = Array.from({ length: coef ? width : 0 }, (_, i) => {
    const input = inputs.get(i);
    const weight = coef?.[columns[0] * width + i];
    const value = contribution ? input?.contributions[columns[0]] : weight;
    const magnitude = single ? Math.abs(value ?? 0)
      : columns.reduce((max, c) => Math.max(max, Math.abs(coef?.[c * width + i] ?? 0)), 0);
    return { i, name: featureNames[i] ?? 'f' + i, value, magnitude, input };
  });
  if (sort === 'magnitude') rows.sort((a, b) => b.magnitude - a.magnitude);
  if (sort === 'name') rows.sort((a, b) => a.name.localeCompare(b.name));
  const limit = rows.reduce((max, r) => Math.max(max, r.magnitude), 0);

  return <section className="viewer" aria-label={kind === 'svm' ? 'Linear SVM' : 'Linear model'}>
    <ModelHeader kind={kind} facts={[
      ['Task', linear.task_type], ['Variant', kind === 'svm' ? 'Linear' : undefined],
      ['Strategy', kind === 'svm' && linear.task_type === 'MULTICLASS' ? 'one-vs-rest' : undefined],
      ['Post-transform', linear.post_transform ?? 'IDENTITY'], ['Features', width || undefined],
      ['Classes', linear.task_type === 'BINARY' ? 2 : classes > 1 ? classes : undefined],
      ['Input', inputLabel ?? undefined],
    ]} chart={coef && width > 0 && <CoefficientChart data={coef} width={width} names={featureNames} />} />
    <div className="tx-content">
      <div className="tx-formula">
        <code>raw score = {bias && 'intercept + '}Σ(input × coefficient)</code>
        {explain && <span>Scores <code>{columns.map(c => fmt(explain.finalScores[c])).join(', ')}</code></span>}
      </div>
      {coef && width > 0 ? <Results items={rows} label="Search features" search={r => r.i + ' ' + r.name}
        controls={<>
          {classes > 1 && <select aria-label="Output class" value={target} onChange={e => setTarget(e.target.value)}>
            <option value="">All classes</option>
            {Array.from({ length: classes }, (_, i) => <option key={i} value={i}>Class {i}</option>)}
          </select>}
          <select aria-label="Sort features" value={sort} onChange={e => setSort(e.target.value)}>
            <option value="">Model order</option>
            <option value="magnitude">{contribution ? 'Largest |contribution|' : 'Largest |coefficient|'}</option>
            <option value="name">Feature name</option>
          </select>
        </>}>
        {page => <table aria-label="Coefficients">
          <thead><tr><th>#</th><th>Feature</th>{explain && <th className="numeric">Input</th>}
            {columns.map(c => <th key={c} className="numeric">{single ? 'Coefficient' : 'Class ' + c}</th>)}
            {contribution && <th className="numeric">Contribution</th>}
            {single && <th>Magnitude</th>}
          </tr></thead>
          <tbody>{page.map(({ i, name, value, input }) => <tr key={i}>
            <td className="model-index">{i}</td>
            <ModelFeature index={i} name={name} tip={featureTooltips?.[i]} />
            {explain && <td className="numeric"><Value value={input?.value} /></td>}
            {columns.map(c => <td key={c} className="numeric"><Value value={coef[c * width + i]} /></td>)}
            {contribution && <td className="numeric tx-highlight"><Value value={value} /></td>}
            {single && <td className="model-meter">{value !== undefined && <Meter value={value} max={limit} signed />}</td>}
          </tr>)}</tbody>
          {bias && <tfoot><tr><td colSpan={explain ? 3 : 2}>Intercept</td>
            {columns.map(c => <td key={c} className="numeric"><Value value={bias[c]} /></td>)}
            {single && <td colSpan={contribution ? 2 : 1} />}
          </tr></tfoot>}
        </table>}
      </Results> : <p className="tx-empty">{coef ? 'Empty coefficient tensor.' : 'Coefficient tensor unavailable.'}</p>}
    </div>
  </section>;
}
