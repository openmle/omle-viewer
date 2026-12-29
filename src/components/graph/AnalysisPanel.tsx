import { createContext, useState } from 'react';
import type { Selection } from '../../state.ts';
import { formatDuration } from '../shared/formatDuration.ts';
import { sameScope, slotRanges, targetStage, type FeatureChoice, type FeatureIndex, type traceFeature } from './featureLineage.ts';
import type { executionProfile } from './profile.ts';
import './AnalysisPanel.css';

export const TraceSlot = createContext<((slot: number) => void) | null>(null);

export function ProfilePanel({ profile, active, jump }: {
  profile: ReturnType<typeof executionProfile>; active: number; jump: (index: number) => void;
}) {
  const [sort, setSort] = useState({ key: 'time', descending: true });
  const rows = [...profile.rows].sort((a, b) => {
    const order = sort.key === 'name' ? a.step.nodeName.localeCompare(b.step.nodeName)
      : sort.key === 'index' ? a.index - b.index : a.time - b.time;
    return sort.descending ? -order : order;
  });
  const heading = (key: string, label: string) => (
    <th aria-sort={sort.key !== key ? 'none' : sort.descending ? 'descending' : 'ascending'}>
      <button onClick={() => setSort({ key, descending: sort.key === key ? !sort.descending : (key === 'time' || key === 'share') })}>
        {label}{sort.key === key ? sort.descending ? ' ↓' : ' ↑' : ''}
      </button>
    </th>
  );
  return <>
    <div className="analysis-summary">
      <div><strong>{formatDuration(profile.total)}</strong> · {rows.length} recorded steps</div>
      <p>Node times for one debug run in this graph. Composite times include their children.</p>
      {profile.total === 0 ? <small>Times are below the clock’s resolution.</small> : <div className="heat-key" title="Relative to the slowest recorded step in this graph">
        <span data-heat="low">Under 25%</span><span data-heat="medium">25–&lt;75%</span><span data-heat="high">75%+ of peak</span>
      </div>}
    </div>
    <table className="profile-table">
      <thead><tr>{heading('index', '#')}{heading('name', 'Node')}{heading('time', 'Time')}{heading('share', 'Share')}</tr></thead>
      <tbody>{rows.map(({ step, index, time, share, heat }) => (
        <tr key={index} data-heat={heat} aria-current={index === active || undefined}
          onClick={() => jump(index)}>
          <td>{index + 1}</td>
          <td><button title={'Go to step ' + (index + 1)}>{step.nodeName}</button>
            <div className="profile-meter"><div style={{ width: (share * 100) + '%' }} /></div>
          </td>
          <td>{formatDuration(time)}</td><td>{(share * 100).toFixed(1)}%</td>
        </tr>
      ))}</tbody>
    </table>
  </>;
}

function FeaturePicker({ labels, value, pick }: { labels: string[]; value: number; pick: (i: number) => void }) {
  const [query, setQuery] = useState('');
  const search = query.trim().toLowerCase();
  const matches: number[] = [];
  for (let i = 0; i < labels.length && matches.length < 250; i++) {
    if (labels[i].toLowerCase().includes(search)) matches.push(i);
  }
  if (!search && value >= 0 && value < labels.length && !matches.includes(value)) matches.unshift(value);
  return <>
    {labels.length > 20 && <input type="search" placeholder="Filter by name or index" aria-label="Filter features"
      value={query} onChange={e => setQuery(e.target.value)} />}
    <select aria-label="Feature" value={matches.includes(value) ? value : -1}
      onChange={e => { pick(Number(e.target.value)); setQuery(''); }}>
      <option value={-1} disabled>{matches.length ? 'Choose a feature' : 'No matches'}</option>
      {matches.map(i => <option key={i} value={i}>{labels[i]}</option>)}
    </select>
    {matches.length >= 250 && labels.length > matches.length && <small>Showing the first 250 matches. Filter to narrow the list.</small>}
  </>;
}

export function LineagePanel({ index, trace, choice, pick, locate, selected }: {
  index: FeatureIndex; trace: ReturnType<typeof traceFeature>; choice: FeatureChoice;
  pick: (choice: FeatureChoice) => void; locate: (selection: Selection) => void; selected: Selection | null;
}) {
  const models = index.stages.filter(s => s.model && s.inputs.some(p => p.slots.length));
  const target = 'nodeName' in choice ? targetStage(index, choice) : undefined;
  const sources = new Map(index.sources.map(p => [p.name, p.slots]));
  const ports = target ? target.inputs : index.sources;
  const options = ports.flatMap(p => p.slots.map((slot, i) => ({ slot, source: p.name, index: i })));
  const value = 'source' in choice ? options.findIndex(o => o.source === choice.source && o.index === choice.index) : choice.index;
  const pickModel = (i: number) => {
    const stage = models[i];
    if (stage) pick({ nodeName: stage.node.name, compositePath: stage.path, index: 0 });
    else pick({ source: index.sources[0].name, index: 0 });
  };
  return <>
    <div className="analysis-summary">
      <div className="trace-mode">
        <button disabled={!index.sources.length} aria-pressed={!target} onClick={() => pickModel(-1)}>From input</button>
        <button aria-pressed={!!target} disabled={!models.length} onClick={() => pickModel(0)}>From model</button>
      </div>
      {target && <select aria-label="Model" value={models.indexOf(target)} onChange={e => pickModel(Number(e.target.value))}>
        {models.map((s, i) => <option key={i} value={i}>{[...s.path, s.node.name].join(' / ')}</option>)}
      </select>}
      <FeaturePicker key={target ? models.indexOf(target) : -1} value={value}
        labels={options.map(({ source, slot, index }, i) =>
          target ? '[' + i + '] ' + slot.name :
            (source === slot.name || slot.name === source + '[' + index + ']' ? slot.name : source + '[' + index + '] · ' + slot.name))}
        pick={i => pick(target ? { ...choice, index: i } : { source: options[i].source, index: options[i].index })} />
      <small>Zero-based slots. Ranges include both ends.</small>
    </div>
    {!trace.origin ? <p>This slot could not be resolved.</p> : <div className="trace-path">
      {trace.sources.map(({ name, indices }) => (
        <button key={name} onClick={() => locate({ kind: 'input', id: name })}>
          <small>Input</small><strong>{name}</strong>
          {sources.get(name)!.length > 1 &&
            <span>[{slotRanges(indices)}] · {indices.slice(0, 3).map(i =>
              sources.get(name)![i].name).join(', ')}{indices.length > 3 && '…'}</span>}
        </button>
      ))}
      {trace.stages.map(({ node, path, outputs, positions, model, possible }) => (
        <button key={JSON.stringify([...path, node.name])}
          aria-current={selected?.kind === 'node' && selected.id === node.name && sameScope(selected.compositePath ?? [], path) || undefined}
          onClick={() => locate({ kind: 'node', id: node.name, compositePath: path })}>
          <small>{[...path, node.op ?? 'Node'].join(' / ')}</small>
          <strong>{node.name}</strong>
          {model ? <span>Model input [{slotRanges(positions)}]</span>
            : outputs.map(p => <span key={p.name}>{p.name}[{slotRanges(p.indices)}]</span>)}
          {possible && <small className="possible-link">Possible dependency · exact mapping unavailable</small>}
        </button>
      ))}
      {!trace.stages.length && <p>No downstream slots found.</p>}
      {!!target && !trace.sources.length && <p>No original input found for this slot.</p>}
    </div>}
  </>;
}
