import { WeightChart } from './charts/Connections.tsx';
import { ModelHeader } from './ModelHeader.tsx';
import { formatNumber as fmt } from '../shared/formatNumber.ts';
// Neural network (MLP) detail viewer.
// Props bar + architecture flow diagram + per-layer weight heatmap.

import { Fragment, useState } from 'react';
import { MatrixPages } from './ParameterTable.tsx';
import { pageIndices } from './modelData.ts';
import { Value } from './ViewerControls.tsx';
import type { NeuralNetwork, DenseLayer, OMLEModel } from '@openmle/omle';
import { useApp } from '../../App.tsx';
import { useTheme } from '../../ThemeContext.tsx';
import { darkHeatColor, lightHeatColor } from '../shared/heatColor.ts';
import { tvFloats, tvShape } from '../shared/tensorValue.ts';

interface Props {
  nn: NeuralNetwork;
  featureNames?: string[];
  featureTooltips?: string[];
  inputLabel?: string | null;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const MAX_COLS = 64;
const MAX_ROWS = 64;


function layerShape(model: OMLEModel | null | undefined, layer: DenseLayer): { outW: number; inW: number } {
  const [outW = 0, inW = 0] = tvShape(layer.weights, model);
  return { outW, inW };
}

function shortAct(act: string): string {
  switch (act) {
    case 'RELU':      return 'ReLU';
    case 'LOGISTIC':  return 'σ';
    case 'TANH':      return 'tanh';
    case 'SOFTMAX':   return 'softmax';
    case 'IDENTITY':  return 'id';
    default:          return act;
  }
}

export function NeuralNetworkViewer({ nn, featureNames = [], featureTooltips, inputLabel }: Props) {
  const { state } = useApp();
  const { theme } = useTheme();
  const heatColor = theme === 'dark' ? darkHeatColor : lightHeatColor;
  const { model } = state;
  const [selectedIdx, setSelectedIdx] = useState(0);

  const [row, setRow] = useState(0);
  const [column, setColumn] = useState(0);
  const [numbers, setNumbers] = useState(false);
  const layers = nn.layers ?? [];
  const shapes = layers.map(l => layerShape(model, l));

  const totalParams = shapes.reduce((sum, { outW, inW }, i) => {
    return sum + outW * inW + (layers[i].bias ? outW : 0);
  }, 0);

  const inputWidth  = shapes[0]?.inW  ?? 0;
  const outputWidth = shapes[shapes.length - 1]?.outW ?? 0;

  const propsBar: [string, string][] = [
    ['Task',       nn.task_type ?? '—'],
    ['Layers',     String(layers.length)],
    ['Input width',   String(inputWidth)],
    ['Output width',  String(outputWidth)],
    ['Parameters', totalParams.toLocaleString()],
    ...(inputLabel ? [['Input', inputLabel] as [string, string]] : []),
  ];

  // Selected layer
  const activeLayer  = layers[selectedIdx];
  const activeShape  = shapes[selectedIdx] ?? { outW: 0, inW: 0 };
  const activeW      = tvFloats(activeLayer?.weights, model);
  const activeBias   = tvFloats(activeLayer?.bias, model);
  const { outW, inW } = activeShape;

  // Heat normalization: symmetric around 0
  let absMax = 1e-9;
  for (const values of [activeW, activeBias]) {
    if (values) for (const value of values) absMax = Math.max(absMax, Math.abs(value));
  }
  const columns = pageIndices(inW, column, MAX_COLS);
  const rows = pageIndices(outW, row, MAX_ROWS);
  const name = (i: number) => selectedIdx === 0 ? featureNames[i] ?? 'f' + i : 'u' + i;
  const tip = (i: number) => selectedIdx === 0 ? featureTooltips?.[i] ?? name(i) : name(i);
  function cell(r: number, label: string, value: number, key: number) {
    const title = 'u' + r + ' · ' + label + ' = ' + value;
    const color = heatColor((value / absMax + 1) / 2);
    const background = numbers ? 'color-mix(in srgb, ' + color + ' 32%, var(--t-surface))' : color;
    return <td key={key} title={title} aria-label={title} style={{ background }}>
      {numbers && <Value value={value} />}
    </td>;
  }

  return (
    <section className="viewer" aria-label="Neural network">
      <ModelHeader kind="neural_network"
        chart={activeW && inW > 0 && <WeightChart layer={selectedIdx} data={activeW} width={inW} names={featureNames} />} facts={propsBar} />

      <div className="tx-content">
        <div className="network-layers">
          {layers.map((layer, i) => {
            const { inW, outW } = shapes[i];
            const label = layer.name || 'Layer ' + i;
            return <Fragment key={i}>
              {i > 0 && <span aria-hidden="true">→</span>}
              <button aria-pressed={selectedIdx === i} onClick={() => { setSelectedIdx(i); setColumn(0); setRow(0); }}>
                <b>{label}</b>
                <code>{inW} → {outW}</code>
                <span>{shortAct(layer.activation)}{layer.bias && ' + bias'}</span>
              </button>
            </Fragment>;
          })}
        </div>
        {activeLayer && activeW && inW && outW ? <>
          <div className="tx-formula">
            <code>output = {shortAct(activeLayer.activation)}(W × input{activeLayer.bias && ' + bias'})</code>
            <span>Weights {outW} × {inW}</span>
          </div>
          <div className="tx-tools">
            <button aria-pressed={!numbers} onClick={() => setNumbers(false)}>Heatmap</button>
            <button aria-pressed={numbers} onClick={() => setNumbers(true)}>Values</button>
            <span className="network-key"><code>{fmt(-absMax)}</code>
              <i className="heat-scale" style={{ background: 'linear-gradient(to right, ' + [0, .5, 1].map(heatColor).join(',') + ')' }} />
              <code>{fmt(absMax)}</code>
            </span>
            <MatrixPages size={outW} offset={row} axis="rows" limit={MAX_ROWS} onChange={setRow} />
            <MatrixPages size={inW} offset={column} axis="columns" limit={MAX_COLS} onChange={setColumn} />
          </div>
          <div className="model-matrix network-weights" key={[selectedIdx, row, column].join('-')}>
            <table className={numbers ? '' : 'compact-weights'} aria-label="Layer weights">
              <thead><tr><th>Unit</th>{activeBias && <th>Bias</th>}
                {columns.map(i => <th key={i} title={tip(i)}><span>{name(i)}</span></th>)}
              </tr></thead>
              <tbody>{rows.map(r => <tr key={r}><th scope="row">u{r}</th>
                {activeBias && cell(r, 'bias', activeBias[r], -1)}
                {columns.map(c => cell(r, tip(c), activeW[r * inW + c], c))}
              </tr>)}</tbody>
            </table>
          </div>
        </> : <p className="tx-empty">{activeLayer ? 'Layer weights unavailable.' : 'No layers available.'}</p>}
      </div>
    </section>
  );
}
