import { useState } from 'react';
import { idfWeights, tokenCounts } from '../../textTransforms.ts';
import { cell } from '../../transformations.ts';
import { fmt, Results, Value, type Trace } from './TransformationControls.tsx';

export function TextVectorView({ model, node, kind, slots, step, output, row }: Trace) {
  const [sort, setSort] = useState('');
  const [nonzero, setNonzero] = useState(false);
  const counts = kind === 'CountVectorizer' ? tokenCounts(model, node, slots) : undefined;
  const idf = counts ? undefined : idfWeights(model, node, slots);
  const size = counts?.terms.length ?? idf?.weights.length ?? 0;
  if (!size) return <p className="tx-empty">{counts ? 'Vocabulary' : 'IDF weights'} unavailable.</p>;
  const rows = Array.from({ length: size }, (_, index) => {
    const term = counts ? counts.terms[index] : idf!.term(index);
    const value = cell(output, row, index);
    const weight = idf?.weights[index];
    const occurrences = counts?.counts.get(index) ?? 0;
    const metric = step ? value : weight;
    const magnitude = typeof metric === 'number' && Number.isFinite(metric) ? Math.abs(metric) : 0;
    return { index, term, occurrences, weight, value, magnitude };
  });
  const max = rows.reduce((m, r) => Math.max(m, r.magnitude), 0);
  const metricLabel = step ? 'Output' : 'IDF';
  const showBars = !!step || !!idf;
  const visible = step && nonzero ? rows.filter(r => r.magnitude > 0) : rows;
  if (sort === 'term') visible.sort((a, b) => a.term.localeCompare(b.term));
  if (sort === 'magnitude') visible.sort((a, b) => b.magnitude - a.magnitude);

  return <>
    <div className="tx-formula">
      <code>{counts ? counts.binary ? 'Present → 1 · Absent → 0' : 'Output = term count' : 'Output = term frequency × IDF'}</code>
      <span>{size.toLocaleString()} {counts ? 'vocabulary terms' : 'weights'}</span>
    </div>
    {counts && step && <>
      <div className="tx-tools">
        <strong>{counts.complete ? 'Input tokens' : 'Captured tokens'}</strong>
        <span>{counts.tokens.length} tokens · {counts.tokens.filter(t => t.index === undefined).length} outside vocabulary</span>
      </div>
      <div className="tx-tokens">{counts.tokens.map(({ value, index }, i) =>
        <code key={i} className={index === undefined ? 'ignored' : 'matched'}>
          {value} {index === undefined ? '· ignored' : '→ #' + index}
        </code>)}</div>
    </>}
    <Results items={visible} search={r => r.index + ' ' + r.term} controls={<>
      <select value={sort} aria-label="Sort terms" onChange={e => setSort(e.target.value)}>
        <option value="">Feature order</option>
        <option value="term">Term name</option>
        {showBars && <option value="magnitude">{metricLabel} magnitude ↓</option>}
      </select>
      {step && <label><input type="checkbox" checked={nonzero} onChange={e => setNonzero(e.target.checked)} />
        Nonzero outputs only</label>}
    </>}>
      {page => <table>
        <thead><tr><th>#</th><th>Term</th>
          {counts && step && <th>{counts.complete ? 'Occurrences' : 'Seen in trace'}</th>}
          {idf && step && <th>Input TF</th>}{idf && <th>IDF</th>}
          {step && <th>Output</th>}{showBars && <th>{metricLabel} magnitude</th>}
        </tr></thead>
        <tbody>{page.map(({ index, term, occurrences, weight, value, magnitude }) =>
          <tr key={index} className={step && (occurrences || magnitude) ? 'tx-match' : ''}>
            <td>{index}</td><td className="tx-term-name">{term}</td>
            {counts && step && <td>{counts.complete ? occurrences : occurrences ? '≥ ' + occurrences : '—'}</td>}
            {idf && step && <td><Value value={slots[index]?.value} /></td>}
            {idf && <td><Value value={weight} /></td>}
            {step && <td className="tx-highlight"><Value value={value} /></td>}
            {showBars && <td>{step && value === undefined ? '—' : <div className="tx-meter" title={fmt(step ? value : weight)}>
              <i style={{ width: (max ? magnitude / max * 100 : 0) + '%' }} />
            </div>}</td>}
          </tr>)}</tbody>
      </table>}
    </Results>
  </>;
}
