import { useEffect, useMemo, useState } from 'react';
import { Engine } from '@openmle/omle';
import type { InferenceOutput, OMLEModel, TensorData } from '@openmle/omle';
import { displayValue, formFields, formPayload, sampleValues } from '../inferenceForm.ts';
import { generateFormValues } from '../sampleGenerator.ts';
import { isOriginal, sliderRange, probabilityRows, numericChange, outputChange } from '../inferenceComparison.ts';
import { SampleToolbar } from './SampleToolbar.tsx';
import { CopyButton } from './shared/CopyButton.tsx';
import { prettyJson } from '../copyJson.ts';
import './LiveInference.css';

export interface Draft {
  model: OMLEModel;
  sample: number;
  values?: string[];
  typing: boolean;
}

interface Props {
  model: OMLEModel;
  draft?: Draft;
  setDraft: (draft: Draft) => void;
  onDebug: (json: string, sample: number) => void;
}

function prepare(model: OMLEModel, sample: number) {
  try {
    const fields = formFields(model);
    const values = sampleValues(model, fields, sample);
    return { fields, engine: new Engine(model), values, input: formPayload(model, fields, values) };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

type Payload = ReturnType<typeof formPayload>['payload'];

function usePrediction(engine: Engine | undefined, payload: Payload | undefined, delay: number) {
  const [result, setResult] = useState<{ payload: Payload; output?: InferenceOutput; error?: string }>();
  useEffect(() => {
    if (!engine || !payload) return;
    const timer = window.setTimeout(() => {
      try {
        setResult({ payload, output: engine.run(payload) });
      } catch (error) {
        setResult({ payload, error: (error as Error).message });
      }
    }, delay);
    return () => window.clearTimeout(timer);
  }, [engine, payload, delay]);
  return result?.payload === payload ? result : undefined;
}

export function LiveInference({ model, draft, setDraft, onDebug }: Props) {
  const current = draft?.model === model ? draft : undefined;
  const sample = current?.sample ?? 0;
  const samples = model.sample_inputs?.cases ?? [];
  // Evaluate the original once per sample. Reset can reuse its prediction.
  const baseline = useMemo(() => prepare(model, sample), [model, sample]);
  const { fields, engine } = baseline;
  const values = current?.values ?? baseline.values;
  const edits = useMemo(() => {
    if (!fields || !values || !baseline.values) return;
    const initial = baseline.values;
    const changes = fields.map((field, i) => !isOriginal(field, values[i], initial[i]));
    const count = changes.filter(Boolean).length;
    // Preserve the full precision of unmodified sample values in both tabs.
    const input = count
      ? formPayload(model, fields, values.map((v, i) => changes[i] ? v : initial[i]))
      : baseline.input;
    return { changes, count, input };
  }, [model, fields, values, baseline]);
  const original = usePrediction(engine, baseline.input?.payload, 0);
  const edited = usePrediction(engine, edits?.count ? edits.input.payload : null, current?.typing ? 250 : 0);

  if (!fields || !values || !edits) return <p className="live-error" role="alert">{baseline.error}</p>;
  const { changes, count, input } = edits;
  const { payload } = input;
  const prediction = count ? edited : original;
  const load = (index: number) => setDraft({ model, sample: index, typing: false });
  const edit = (i: number, value: string, typing: boolean) => {
    const next = values.slice();
    next[i] = value;
    setDraft({ model, sample, values: next, typing });
  };

  return (
    <div className="live-inference">
      <SampleToolbar samples={samples} index={sample} onSelect={load} onReset={() => load(sample)}
        onGenerate={() => setDraft({ model, sample, values: generateFormValues(model, fields), typing: false })}>
        {!!count && <span className="live-edits" role="status">{count} modified<span> {count === 1 ? 'field' : 'fields'}</span></span>}
        <CopyButton label="Copy inference input JSON" text="Copy input" disabled={!payload} getText={() => prettyJson(payload)} />
        <CopyButton label="Copy inference output JSON" text="Copy output" disabled={!prediction?.output}
          getText={() => prettyJson(prediction?.output)} />
        <button className="sample-primary" disabled={!payload} title="Open these inputs in the Debug editor"
          onClick={() => onDebug(prettyJson(payload), sample)}>Open in Debug</button>
      </SampleToolbar>
      <div className="live-panes">
        <div className="live-fields" role="group" aria-label="Model inputs">
          {fields.map(({ kind, label, choices, imputed, feature, input: spec }, i) => {
            const error = input.errors[i];
            const range = sliderRange(fields[i]);
            const initial = baseline.values[i];
            const originalLabel = choices.find(c => c.value === initial)?.label ?? (displayValue(fields[i], initial) || (imputed ? 'missing' : 'empty'));
            const restore = 'Restore ' + label + ' to ' + originalLabel;
            const numeric = kind === 'number' || kind === 'integer';
            const id = 'live-field-' + i;
            const attrs = {
              id, value: displayValue(fields[i], values[i]), 'aria-invalid': !!error,
              'aria-describedby': error ? id + '-error' : undefined,
            };
            return (
              <div className="live-field" key={id} data-modified={changes[i] || undefined}>
                <label htmlFor={id} title={feature?.description ?? spec.description ?? label}>{label}</label>
                <div>
                  <div className="live-control">
                    {choices.length > 0 ? (
                      <select {...attrs} onChange={e => edit(i, e.target.value, false)}>
                        {!choices.some(c => c.value === values[i]) && <option value={values[i]} disabled>Choose a value</option>}
                        {choices.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                      </select>
                    ) : (
                      <input {...attrs} type={numeric ? 'number' : 'text'} step={kind === 'integer' ? 1 : numeric ? 'any' : undefined}
                        placeholder={imputed ? 'Missing (imputed)' : kind === 'basket' ? 'Comma-separated items' : undefined}
                        onChange={e => edit(i, e.target.value, true)} />
                    )}
                    {changes[i] && (
                      <button className="live-restore" title={restore} aria-label={restore}
                        onClick={() => {
                          edit(i, initial, false);
                          document.getElementById(id)?.focus();
                        }}>
                        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor"
                          strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M6 2 2 6l4 4M2 6h8a4 4 0 0 1 0 8H8" />
                        </svg>
                      </button>
                    )}
                  </div>
                  {range && <input type="range" {...range} aria-label={'Adjust ' + label}
                    value={values[i]} onChange={e => edit(i, e.target.value, true)} />}
                  {error && <div id={id + '-error'} className="live-error">{error}</div>}
                </div>
              </div>
            );
          })}
        </div>
        <div className="live-results" role="status" aria-label="Inference results">
          {prediction?.output
            ? count && original?.output
              ? <Comparison model={model} original={original.output} output={prediction.output} />
              : <Results model={model} output={prediction.output} />
            : <span className={prediction?.error ? 'live-error' : undefined}>{input.message ?? prediction?.error ?? 'Updating…'}</span>}
        </div>
      </div>
    </div>
  );
}

function Results({ model, output }: { model: OMLEModel; output: InferenceOutput }) {
  if (!Object.keys(output).length) return <>The model returned no outputs.</>;
  return Object.entries(output).map(([name, tensor]) => {
    const spec = model.outputs?.find(o => o.name === name);
    if (spec?.role === 'PROBABILITY') {
      const rows = probabilityRows(model, spec, tensor);
      return (
        <section key={name} aria-label={name}>
          <div className="live-output-label">{name}</div>
          {rows.map(({ label, value, i }) => (
            <div className="live-probability" key={i} title={String(value)}>
              <span>{String(label)}</span>
              <div><div style={{ width: Math.max(0, Math.min(100, value * 100)) + '%' }} /></div>
              <span>{(value * 100).toFixed(1)}%</span>
            </div>
          ))}
        </section>
      );
    }
    return (
      <section className="live-output" key={name}>
        <span className="live-output-label">{name}</span>
        <strong><OutputValue tensor={tensor} /></strong>
      </section>
    );
  });
}

function OutputValue({ tensor }: { tensor: TensorData }) {
  const values = [...tensor.data].filter(v => v !== '');
  return <span title={values.join(', ')}>
    {values.map(v => typeof v === 'number' ? Number(v.toPrecision(7)) : String(v)).join(', ') || 'No result'}
  </span>;
}

function Comparison({ model, original, output }: {
  model: OMLEModel; original: InferenceOutput; output: InferenceOutput;
}) {
  return (
    <table className="live-comparison" aria-label="Prediction changes">
      <thead><tr><th scope="col">Output</th><th scope="col">Original</th><th scope="col">Current</th><th scope="col">Change</th></tr></thead>
      <tbody>
        {Object.entries(output).map(([name, tensor]) => {
          const spec = model.outputs?.find(o => o.name === name);
          const prior = original[name];
          if (spec?.role === 'PROBABILITY') {
            return probabilityRows(model, spec, tensor, prior).map(({ label, i, value, before }) => (
              <tr key={name + '/' + i} data-changed={before !== value || undefined}>
                <th scope="row" title={name + ' · ' + label}>
                  {Number.isNaN(Number(label)) ? label : 'Class ' + label}
                  <div className="live-track"><div style={{ width: Math.max(0, Math.min(100, value * 100)) + '%' }} /></div>
                </th>
                <td title={String(before)}>{typeof before === 'number' ? (before * 100).toFixed(1) + '%' : '—'}</td>
                <td title={String(value)}>{(value * 100).toFixed(1)}%</td>
                <td title="Change in percentage points">{typeof before === 'number' ? numericChange(before, value, true) : '—'}</td>
              </tr>
            ));
          }
          const change = prior ? outputChange(model, spec, prior, tensor) : '—';
          return (
            <tr key={name} data-changed={!['Same', '0', '—'].includes(change) || undefined}>
              <th scope="row">{name}</th>
              <td>{prior ? <OutputValue tensor={prior} /> : '—'}</td>
              <td><OutputValue tensor={tensor} /></td>
              <td>{change}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
