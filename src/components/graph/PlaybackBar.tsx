import type { PlaybackTimeline } from './scopedSteps.ts';
import { shortcuts } from '../shortcuts.ts';
import './PlaybackBar.css';

interface Props {
  timeline: PlaybackTimeline;
  stepIdx: number;
  parent?: string;
  onStepOut: () => void;
  isPlaying: boolean;
  onToggleGroup: (index: number) => void;
  onToggle: () => void;
  onJump: (index: number) => void;
  onLocate: () => void;
  onClose: () => void;
}

export function PlaybackBar({ timeline, stepIdx, parent, onStepOut, isPlaying, onToggleGroup, onToggle, onJump, onLocate, onClose }: Props) {
  const { stops, markers, groups } = timeline;
  const { step, breakpoint, completed } = stops[stepIdx];
  const last = stops.length - 1;
  const total = markers.length;
  const expanded = groups.some(group => group.stop === stepIdx);
  const toggleLabel = (expanded ? 'Collapse' : 'Expand') + ' steps for ' + step.nodeName;
  // Give the first and last dots room for a group border on either side.
  const unit = 100 / Math.max(1, groups.length ? total : total - 1);
  const inset = groups.length ? unit / 2 : 0;
  return <div className="playback">
    {parent && <div className="playback-scope">
      <button {...shortcuts.stepOut.props} onClick={onStepOut}>↑ Step out</button>
      <span className="playback-name" title={parent}>{parent}</span>
    </div>}
    <div className="playback-controls">
      <button onClick={() => onJump(0)} title="First step">⏮</button>
      <button onClick={() => onJump(Math.max(0, stepIdx - 1))} {...shortcuts.previous.props}>⏪</button>
      <button {...(isPlaying ? shortcuts.pause : shortcuts.play).props} onClick={onToggle}>
        {isPlaying ? '⏸' : '▶'}
      </button>
      <button onClick={() => onJump(Math.min(last, stepIdx + 1))} {...shortcuts.next.props}>⏩</button>
      <button onClick={() => onJump(last)} title="Last step">⏭</button>
    </div>
    <div className="playback-track" onClick={e => {
      const box = e.currentTarget.getBoundingClientRect();
      const percent = (e.clientX - box.left) / box.width * 100;
      const marker = Math.round((percent - inset) / unit);
      onJump(markers[Math.max(0, Math.min(total - 1, marker))]);
    }}>
      {groups.map(({ stop, start, end }) => {
        const group = stops[stop];
        const title = [...group.path, group.step.nodeName].join(' / ') + ' · ' +
          (end === start + 1 ? 'Step ' + end : 'Steps ' + (start + 1) + '–' + end) +
          (group.breakpoint ? ' · Breakpoint' : '');
        return <button key={stop} className="step-group" title={title + ' · Double-click to collapse'} aria-label={title}
          aria-expanded="true" onDoubleClick={() => onToggleGroup(stop)}
          aria-current={stepIdx === stop ? 'true' : undefined}
          data-breakpoint={group.breakpoint || undefined}
          data-nested={group.path.length > 0 || undefined}
          style={{ left: start * unit + '%', width: (end - start) * unit + '%' }}
          onClick={e => { e.stopPropagation(); onJump(stop); }} />;
      })}
      <div className="playback-line" style={{ left: inset + '%', right: inset + '%' }} />
      <div className="playback-fill" style={{ left: inset + '%', width: Math.max(0, completed - 1) * unit + '%' }} />
      {markers.map((stopIndex, i) => {
        const { step: s, path, breakpoint: stop, childCount: count, parent: enclosing } = stops[stopIndex];
        const toggle = count ? stopIndex : enclosing;
        const title = 'Step ' + (i + 1) + ' · ' + [...path, s.nodeName].join(' / ') + (stop ? ' · Breakpoint' : '') +
          (count !== undefined ? ' · Composite' : '') +
          (s.warnings.length ? ' · ' + s.warnings.length + ' warnings' : '');
        const hint = count ? ' · Double-click to expand' : enclosing !== undefined ? ' · Double-click to collapse group' : '';
        return <button className="step-marker" key={i} title={title + hint} aria-label={title}
          aria-expanded={count ? false : undefined}
          onDoubleClick={toggle !== undefined ? () => onToggleGroup(toggle) : undefined}
          data-composite={count !== undefined || undefined}
          aria-current={stepIdx === stopIndex ? 'step' : undefined}
          style={{ left: (inset + i * unit) + '%', width: 'min(26px, ' + 100 / total + '%)',
            color: stop ? 'var(--t-err)' : s.warnings.length ? 'var(--t-warn)' :
              count !== undefined ? 'var(--t-node-lbl-out)' :
              i < completed ? 'var(--t-accent)' : 'var(--t-faint)' }}
          onClick={e => { e.stopPropagation(); onJump(stopIndex); }}>
          {count !== undefined && <span>{count}</span>}
        </button>;
      })}
    </div>
    <div className="playback-status">
      {completed} / {total}
      {breakpoint && <span className="breakpoint-dot" title="Breakpoint" />}
      {!!step.children?.length && <button className="playback-disclosure" title={toggleLabel}
        aria-label={toggleLabel} aria-expanded={expanded} onClick={() => onToggleGroup(stepIdx)}>
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>}
      <button type="button" className="playback-name" onClick={onLocate}
        title={'Locate current step · ' + step.nodeName} aria-label={'Locate current step ' + step.nodeName}>
        {step.nodeName}
      </button>
      {!!step.warnings.length && <span style={{ color: 'var(--t-warn)' }}>⚠ {step.warnings.length}</span>}
    </div>
    <button className="playback-close" onClick={onClose} title="Close playback">✕</button>
  </div>;
}
