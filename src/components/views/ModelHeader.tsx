import type { ReactNode } from 'react';
import { ChartButton } from './charts/ChartButton.tsx';
import type { SerializedTensor } from '@openmle/omle';
import { isTransformation, viewerTitles, type ViewerKind } from '../../modelViewer.ts';
import { formatNumber } from '../shared/formatNumber.ts';
import { useModelStep } from './useModelStep.ts';
import './ModelHeader.css';

type Fact = [string, string | number | undefined];

function outputPreview(tensor: SerializedTensor, row: number) {
  if (!tensor.data?.length) return '—';
  const width = tensor.shape.slice(1).reduce((a, b) => a * b, 1);
  const values = tensor.data.slice(row * width, row * width + Math.min(4, width))
    .map(v => typeof v === 'number' ? formatNumber(v) : String(v));
  if (!values.length) return '—';
  if (width > values.length) values.push('…');
  return width === 1 ? values[0] : '[' + values.join(', ') + ']';
}

export function ModelHeader({ kind, facts, title, badge, chart }: {
  kind: ViewerKind; facts: Fact[]; title?: string; badge?: string; chart?: ReactNode;
}) {
  const step = useModelStep();
  const task = String(facts.find(([key]) => key === 'Task')?.[1] ?? '').toLowerCase();
  const taskName = task === 'binary' ? 'Binary classification'
    : task === 'multiclass' ? 'Multiclass classification'
    : task === 'task_type_unspecified' || task === '—' ? '' : task.replace(/_/g, ' ');
  const summary = facts.filter(([key, value]) => key !== 'Task' && value != null && value !== '—');
  // Views with row selectors render their own trace summaries.
  const outputs = step && !isTransformation(kind) && kind !== 'anomaly_detection' && kind !== 'association_rules'
    ? Object.entries(step.outputs) : [];
  return (
    <header className="model-header">
      <div className="model-heading">
        <h2>{title ?? viewerTitles[kind]}</h2>
        {(badge || taskName) && <span>{badge ?? taskName}</span>}
        {chart && <ChartButton title={title ?? viewerTitles[kind]}>{chart}</ChartButton>}
      </div>
      {summary.length > 0 && <dl>
        {summary.map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd title={String(value)}>{value}</dd></div>
        ))}
      </dl>}
      {outputs.length > 0 && <div className="model-debug">
        <strong>Debug{outputs.some(([, t]) => t.shape[0] > 1) && ' · Row ' + ((step?.row ?? 0) + 1)}</strong>
        {outputs.map(([name, tensor]) => <span key={name}>{name} <b>{outputPreview(tensor, step?.row ?? 0)}</b></span>)}
      </div>}
    </header>
  );
}
