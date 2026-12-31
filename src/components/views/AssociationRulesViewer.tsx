import { RuleChart } from './charts/Connections.tsx';
import { ModelHeader } from './ModelHeader.tsx';
import { useMemo, useState } from 'react';
import type { Node } from '@openmle/omle';
import { capturedBaskets, matchRules, metrics, readRules, type Metric } from '../../associationRules.ts';
import { traceSize } from '../../transformations.ts';
import { useDebugRow } from './useDebugRow.ts';
import { useModelStep } from './useModelStep.ts';
import './AssociationRulesViewer.css';

const pageSize = 100;
const metricLabels = {
  confidence: 'Confidence',
  support: 'Support',
  lift: 'Lift',
};

function Items({ values }: { values: string[] }) {
  return <div className="rules-items">{values.map((value, i) => <code key={i}>{value}</code>)}</div>;
}

function Contribution({ added, consequent, basket }: {
  added?: string[];
  consequent: string[];
  basket: Set<string>;
}) {
  if (!added) return <span aria-label="No match">—</span>;
  if (added.length) return <Items values={added} />;
  return consequent.every(item => basket.has(item)) ? 'In basket' : 'Already covered';
}

function Score({ metric, value }: { metric: Metric; value: number }) {
  if (!Number.isFinite(value)) return <>—</>;
  if (metric === 'lift') return <span title={String(value)}>{Number(value.toPrecision(4))}×</span>;
  return (
    <div className="rules-score" title={String(value)}>
      <span><i style={{ width: `${Math.min(100, Math.max(0, value * 100))}%` }} /></span>
      {(value * 100).toFixed(2)}%
    </div>
  );
}

export function AssociationRulesViewer({ node }: { node: Node }) {
  const step = useModelStep();
  const input = step && Object.values(step.inputs)[0];
  const baskets = useMemo(() => capturedBaskets(input), [input]);
  const { captured } = traceSize(step);
  const { row, setRow } = useDebugRow(node, captured);
  const [query, setQuery] = useState('');
  const [matchedOnly, setMatchedOnly] = useState(false);
  const [sort, setSort] = useState<Metric | ''>('');
  const [page, setPage] = useState(0);
  const data = useMemo(() => readRules(node), [node]);
  const basket = baskets[row];
  const matches = useMemo(() => basket && 'rules' in data ? matchRules(data.rules, basket) : null, [data, basket]);
  const filtered = useMemo(() => {
    if ('error' in data) return [];
    const text = query.trim().toLowerCase();
    const includes = (s: string) => s.toLowerCase().includes(text);
    const visible = data.rules.filter(rule =>
      (!matches || !matchedOnly || matches.has(rule.index)) &&
      (!text || rule.antecedent.some(includes) || rule.consequent.some(includes)));
    const scores = sort && data.scores[sort];
    if (scores) visible.sort((a, b) => scores[b.index] - scores[a.index]);
    return visible;
  }, [data, query, matches, matchedOnly, sort]);

  if ('error' in data || !data.rules.length) {
    return <section className="viewer rules-view" aria-label="Association rules">
      <ModelHeader kind="association_rules" facts={[]} />
      <div className="tx-empty" role={'error' in data ? 'alert' : 'status'}>
        {'error' in data ? data.error : 'This model contains no association rules.'}
      </div>
    </section>;
  }
  const suggestions = matches ? Array.from(matches.values()).flat() : [];
  const columns = metrics.filter(metric => data.scores[metric]);
  const pageCount = Math.ceil(filtered.length / pageSize);
  const current = Math.max(0, Math.min(page, pageCount - 1));
  const start = current * pageSize;

  return (
    <section className="viewer rules-view" aria-label="Association rules">
      <ModelHeader kind="association_rules"
        chart={filtered.length > 0 && <RuleChart rules={filtered} scores={data.scores} />} facts={[
        ['Rules', data.rules.length], ['Distinct items', data.itemCount], ['Consequent items', data.consequentCount],
      ]} />
      <div className="tx-formula"><code>antecedent ⊆ basket → suggest new items from the consequent</code></div>
      <div className="tx-tools rules-tools">
        <input type="search" placeholder="Search items…" aria-label="Search items" value={query}
          onChange={e => { setQuery(e.target.value); setPage(0); }} />
        {columns.length > 0 && (
          <select aria-label="Sort rules" value={sort} onChange={e => { setSort(e.target.value as Metric | ''); setPage(0); }}>
            <option value="">Model order</option>
            {columns.map(metric => <option key={metric} value={metric}>{metricLabels[metric]} ↓</option>)}
          </select>
        )}
        <span role="status">{filtered.length} of {data.rules.length}</span>
        {pageCount > 1 && <>
          <button disabled={!current} onClick={() => setPage(current - 1)}>Previous</button>
          {current + 1} / {pageCount}
          <button disabled={current + 1 >= pageCount} onClick={() => setPage(current + 1)}>Next</button>
        </>}
      </div>
      {step && (
        <div className="rules-trace model-debug">
          <strong>Debug</strong>
          {captured > 1 && (
            <select aria-label="Debug row" value={row}
              onChange={e => { setRow(Number(e.target.value)); setPage(0); }}>
              {Array.from({ length: captured }, (_, i) => <option key={i} value={i}>Row {i + 1}</option>)}
            </select>
          )}
          {matches ? <>
            <label><input type="checkbox" checked={matchedOnly}
              onChange={e => { setMatchedOnly(e.target.checked); setPage(0); }} /> Matched only ({matches.size})</label>
            <span>New items in model order</span>
            {suggestions.length ? <Items values={suggestions} /> : <strong>None</strong>}
          </> : <span>Incomplete basket for this row</span>}
        </div>
      )}
      {input && baskets.length < input.shape[0] && (
        <div className="rules-note">Debug captured {baskets.length} complete rows out of {input.shape[0]}.</div>
      )}
      <div className="tx-content rules-scroll" key={JSON.stringify([current, sort, query, matchedOnly, row])}>
        <table>
          <thead><tr>
            <th>#</th><th title="All these items must be in the basket">Antecedent</th>
            <th aria-label="implies" /><th title="Items suggested when the rule matches">Consequent</th>
            {columns.map(metric => <th key={metric}>{metricLabels[metric]}</th>)}
            {matches && <th>New items</th>}
          </tr></thead>
          <tbody>
            {filtered.slice(start, start + pageSize).map(rule => {
              const added = matches?.get(rule.index);
              return (
                <tr key={rule.index} className={added ? 'tx-match rules-match' : ''}>
                  <td>{rule.index + 1}</td>
                  <td><Items values={rule.antecedent} /></td>
                  <td>→</td>
                  <td><Items values={rule.consequent} /></td>
                  {columns.map(metric => <td key={metric}><Score metric={metric} value={data.scores[metric]![rule.index]} /></td>)}
                  {matches && <td><Contribution added={added} consequent={rule.consequent} basket={basket} /></td>}
                </tr>
              );
            })}
          </tbody>
        </table>
        {!filtered.length && <div className="tx-empty">No rules match the current filters.</div>}
      </div>
    </section>
  );
}
