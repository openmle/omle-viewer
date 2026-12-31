import { useMemo, useState } from 'react';
import { tensorToData, type TensorValue } from '@openmle/omle';
import { useApp } from '../../App.tsx';
import { tvTensor } from '../shared/tensorValue.ts';
import { pageIndices } from './modelData.ts';
import { Value } from './ViewerControls.tsx';

type Parameter = { label: string; value?: TensorValue; vector?: boolean; rows?: boolean; columns?: boolean };

export function Parameters({ items, names }: { items: Parameter[]; names: string[] }) {
  const [selection, setSelection] = useState(0);
  if (!items.length) return <p className="tx-empty">No parameters available.</p>;
  return <>
    {items.length > 1 && <div className="tx-tools">
      {items.map(({ label }, i) => (
        <button key={label} aria-pressed={i === selection} onClick={() => setSelection(i)}>{label}</button>
      ))}
    </div>}
    <ParameterTable key={selection} parameter={items[selection]} names={names} />
  </>;
}

export function MatrixPages({ size, offset, limit, axis, onChange }: {
  size: number; offset: number; limit: number; axis: string; onChange: (offset: number) => void;
}) {
  if (size <= limit) return null;
  return <div className="matrix-pages">
    <button disabled={!offset} onClick={() => onChange(offset - limit)}>Previous {axis}</button>
    {offset + 1}–{Math.min(offset + limit, size)} of {size}
    <button disabled={offset + limit >= size} onClick={() => onChange(offset + limit)}>Next {axis}</button>
  </div>;
}

function ParameterTable({ parameter, names }: { parameter: Parameter; names: string[] }) {
  const { state: { model } } = useApp();
  const [rowOffset, setRowOffset] = useState(0);
  const [columnOffset, setColumnOffset] = useState(0);
  const tensor = tvTensor(parameter.value, model);
  const values = useMemo(() => tensor && tensorToData(tensor), [tensor]);
  const max = useMemo(() => {
    let limit = 0;
    if (values) for (const x of values.data) if (Number.isFinite(x)) limit = Math.max(limit, Math.abs(Number(x)));
    return limit || 1;
  }, [values]);
  if (!values?.data.length) return <p className="tx-empty">No dense values available for {parameter.label.toLowerCase()}.</p>;
  const { shape, data } = values;
  const width = !parameter.vector && shape.length === 2 ? shape[1] : 1;
  if (width < 1 || data.length % width) return <p className="tx-empty">Invalid parameter dimensions.</p>;
  const height = data.length / width;
  const feature = (i: number) => names[i] ?? 'f' + i;
  const rows = pageIndices(height, rowOffset, 50);
  const columns = pageIndices(width, columnOffset, 32);
  const rowLabels = parameter.vector || parameter.rows;
  return <>
    <div className="tx-tools">
      <strong>{parameter.label} · {shape.join(' × ') || 'Scalar'}</strong>
      <MatrixPages size={height} offset={rowOffset} limit={50} axis="rows" onChange={setRowOffset} />
      <MatrixPages size={width} offset={columnOffset} limit={32} axis="columns" onChange={setColumnOffset} />
    </div>
    <div className="model-matrix" key={rowOffset + '-' + columnOffset}>
      <table aria-label={parameter.label}>
        <thead><tr><th>{rowLabels ? 'Feature' : 'Row'}</th>
          {columns.map(c => <th key={c}>{parameter.columns ? feature(c) : width === 1 ? 'Value' : '#' + c}</th>)}
        </tr></thead>
        <tbody>{rows.map(r => (
          <tr key={r}><th scope="row">{rowLabels ? feature(r) : r + 1}</th>
            {columns.map(c => {
              const value = Number(data[r * width + c]);
              const color = value < 0 ? 'var(--t-accent)' : 'var(--t-node-lbl-out)';
              const background = 'color-mix(in srgb, ' + color + ' ' + (Math.abs(value) / max * 30) + '%, var(--t-surface))';
              return <td key={c} style={{ background }}><Value value={value} /></td>;
            })}
          </tr>
        ))}</tbody>
      </table>
    </div>
  </>;
}
