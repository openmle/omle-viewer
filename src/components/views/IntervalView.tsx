import { useState } from 'react';
import { intervalGroups } from '../../featureTransforms.ts';
import { cell } from '../../transformations.ts';
import { Results, Value, type Trace } from './TransformationControls.tsx';

export function IntervalView({ model, node, kind, slots, output, row, step }: Trace) {
  const [feature, setFeature] = useState(0);
  const groups = intervalGroups(model, node, slots);
  const group = groups[feature];
  if (!group) return <p className="tx-empty">Interval parameters are missing or inconsistent.</p>;
  const { input, bins, match, rule } = group;
  const buckets = kind === 'Bucketizer';
  const entries = bins.map((bin, index) => ({ ...bin, index }));
  return <>
    <div className="tx-formula">
      <code>{buckets ? 'Bucket = number of boundaries ≤ input' : 'First matching interval → mapped value'}</code>
      <span>Brackets include an endpoint. Parentheses exclude it.</span>
    </div>
    <div className="tx-tools">
      <select aria-label="Input feature" value={feature} onChange={e => setFeature(Number(e.target.value))}>
        {groups.map(g => <option key={g.index} value={g.index}>{g.index} · {g.name}</option>)}
      </select>
      {step && <div>Input <code>{input === undefined ? '—' : String(input)}</code> → {rule ?? 'Input unavailable'} → Output <Value value={cell(output, row, feature)} /></div>}
      {!buckets && <span>Missing → <Value value={group.missingValue} /> · Default → <Value value={group.fallback} /></span>}
    </div>
    <Results key={feature} items={entries} search={bin => [bin.index, bin.interval, bin.value].join(' ')}>
      {page => <table>
        <thead><tr>{!buckets && <th>#</th>}<th>Interval</th><th>{buckets ? 'Bucket' : 'Mapped value'}</th>{step && <th>Match</th>}</tr></thead>
        <tbody>{page.map(bin => <tr key={bin.index} className={match === bin.index ? 'tx-match' : ''}>
          {!buckets && <td>{bin.index}</td>}<td><code>{bin.interval}</code></td><td><Value value={bin.value} /></td>
          {step && <td>{match === bin.index && 'Matched'}</td>}
        </tr>)}</tbody>
      </table>}
    </Results>
  </>;
}
