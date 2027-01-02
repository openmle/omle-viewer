import { compositeScope, findNodeAtPath } from './graph/layout.ts';
import { FONT } from './typography.ts';
import React, { useLayoutEffect, useRef, useState } from 'react';
import { featureSource, inputFeatureRows, modelFeatures } from '../modelFeatures.ts';
import { scalarValue, tensorToData } from '@openmle/omle';
import { useApp } from '../App.tsx';
import { formatTensorShape, tvTensor } from './shared/tensorValue.ts';
import { formatDuration } from './shared/formatDuration.ts';
import type { Selection } from '../state.ts';
import { VerificationView, VerificationIcon } from './views/VerificationView.tsx';
import { NodeView } from './views/NodeView.tsx';
import { InputOutputView } from './views/InputOutputView.tsx';
import { InspectorTabs } from './shared/InspectorTabs.tsx';
import { OverviewView } from './views/OverviewView.tsx';
import { JsonView } from './shared/JsonView.tsx';
import { CopyButton } from './shared/CopyButton.tsx';
import { tensorValuesJson } from '../copyJson.ts';

function InspectorHeader({ overview }: { overview: boolean }) {
  const { state, dispatch } = useApp();
  const { selectionHistory, selectionCursor } = state;
  const canBack = selectionCursor > 0;
  const canFwd = selectionCursor < selectionHistory.length - 1;
  return (
    <div style={styles.panelTitle}>
      <span>Inspector</span>
      <div style={styles.navBtns}>
        <button className="canvas-action" title="Model overview" aria-label="Model overview"
          disabled={overview} style={{ opacity: overview ? 0.4 : 1 }}
          onClick={() => dispatch({ type: 'SET_SELECTION', selection: { kind: 'overview', id: 'overview' } })}>
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor"
            strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
            <path d="M1.5 7 8 1.5 14.5 7M3 6v8h3.5V9.5h3V14H13V6" />
          </svg>
        </button>
        <button
          style={{ ...styles.navBtn, opacity: canBack ? 1 : 0.35 }}
          disabled={!canBack}
          onClick={() => dispatch({ type: 'SELECTION_BACK' })}
          title="Back"
        >←</button>
        <button
          style={{ ...styles.navBtn, opacity: canFwd ? 1 : 0.35 }}
          disabled={!canFwd}
          onClick={() => dispatch({ type: 'SELECTION_FORWARD' })}
          title="Forward"
        >→</button>
      </div>
    </div>
  );
}

export function Inspector() {
  const { state: { selection, navHistory, navCursor } } = useApp();
  const overview = selection?.kind === 'overview' || (!selection && navHistory[navCursor]?.view.kind !== 'tree');
  return (
    <div style={styles.root}>
      <InspectorHeader overview={overview} />
      {/* Preserve expanded groups and scroll position while inspecting an item. */}
      <OverviewView visible={overview} />
      {!overview && <SelectedItem />}
    </div>
  );
}

function SelectedItem() {
  const { state, verification } = useApp();
  const { model, selection, navHistory, navCursor } = state;
  const currentView = navHistory[navCursor]?.view ?? { kind: 'top_graph' };

  if (!model) return null;

  if (currentView.kind === 'tree' && (!selection || (
    selection.kind === 'node' && selection.id === currentView.nodeName &&
    (selection.compositePath ?? []).join('\0') === currentView.compositePath.join('\0')
  ))) {
    const node = findNodeAtPath(model.nodes ?? [], currentView.compositePath, currentView.nodeName);
    // Standalone trees are executable nodes and have the same Execution
    // tab as other models. Only ensemble members need the tree-only panel.
    if (node?.tree && selection) return <div style={styles.root}>
      <NodeView node={node} />
    </div>;
    const tree = node?.tree_ensemble?.trees?.[currentView.treeIndex] ?? (currentView.treeIndex === 0 ? node?.tree : undefined);
    const ensemble = node?.tree_ensemble;
    return (
      <div style={styles.root}>
        <TreeInfoPanel
          ensembleName={currentView.nodeName}
          treeIndex={currentView.treeIndex}
          tree={tree ?? null}
          ensemble={ensemble ?? null}
        />
      </div>
    );
  }

  // These views manage their own layout (flex column, height 100%),
  // so render them as direct flex children of root.
  if (selection?.kind === 'node' || selection?.kind === 'composite') {
    const node = findNodeAtPath(model.nodes ?? [], selection.compositePath ?? [], selection.id);
    return (
      <div style={styles.root}>
        {node
          ? <NodeView node={node} />
          : <div style={styles.content}><div style={styles.notFound}>Node not found</div></div>
        }
      </div>
    );
  }

  if (selection?.kind === 'input' || selection?.kind === 'feature') {
    if (selection.compositePath?.length) {
      const port = compositeScope(model, selection.compositePath)?.inputs.find(p => p.internal === selection.id);
      const spec = { name: port?.external ?? selection.id, type: port?.type };
      return (
        <div style={styles.root}>
          <InputOutputView key={JSON.stringify(selection)} spec={spec} kind="input" internalName={selection.id} />
        </div>
      );
    }
    const all = modelFeatures(model);
    const selectedFeature = selection.kind === 'feature' ? selection : undefined;
    const inputName = selectedFeature ? featureSource(all, selectedFeature) : selection.id;
    const inp = model.inputs?.find(i => i.name === inputName);
    const features = inp && inputFeatureRows(all, inp.name).get(inp.name);
    return (
      <div style={styles.root}>
        {inp
          ? <InputOutputView key={JSON.stringify(selection)} spec={inp} kind="input" features={features} selectedFeature={selectedFeature} />
          : <div style={styles.content}><div style={styles.notFound}>Input not found</div></div>
        }
      </div>
    );
  }

  if (selection?.kind === 'output') {
    if (selection.compositePath?.length) {
      const cp = selection.compositePath;
      const compositeNode = findNodeAtPath(model.nodes ?? [], cp.slice(0, -1), cp[cp.length - 1]);
      // selection.id is the internal (from_name); look up alias to find external (to_name)
      const alias = compositeNode?.composite?.output_aliases?.find(a => a.from_name === selection.id);
      const externalName = alias?.to_name ?? selection.id;
      const out = compositeNode?.outputs?.find(o => o.name === externalName);
      return (
        <div style={styles.root}>
          {out
            ? <InputOutputView key={JSON.stringify(selection)} spec={out} kind="output" internalName={selection.id} />
            : <div style={styles.content}><div style={styles.notFound}>Output not found</div></div>
          }
        </div>
      );
    }
    const out = model.outputs?.find(o => o.name === selection.id);
    return (
      <div style={styles.root}>
        {out
          ? <InputOutputView key={JSON.stringify(selection)} spec={out} kind="output" />
          : <div style={styles.content}><div style={styles.notFound}>Output not found</div></div>
        }
      </div>
    );
  }

  if (selection?.kind === 'target') {
    const target = model.targets?.find(t => t.name === selection.id);
    return (
      <div style={styles.root}>
        {target
          ? <TargetView target={target} />
          : <div style={styles.content}><div style={styles.notFound}>Target not found</div></div>
        }
      </div>
    );
  }

  if (!selection) return null;

  if (selection.kind === 'tensor') {
    const entry = model.tensor_entries?.find(t => t.id === selection.id);
    if (!entry) return <div style={styles.root}><div style={styles.empty}>Tensor not found</div></div>;
    const t = entry.dense;
    const s = entry.sparse;
    return (
      <div style={styles.root}>
        <ViewShell icon="▦" title={entry.id} mono
          action={<CopyButton label="Copy tensor values" disabled={!t && !s} getText={() => tensorValuesJson(t, s)} />}
          badge={(() => { const shape = t?.type?.shape ?? s?.type?.shape; return shape && shape.length > 0 ? `${shape.length}D` : undefined; })()}>
          <Section label="Tensor">
            {t && (
              <>
                {t.name && <Row k="Name" v={t.name} />}
                <Row k="dtype" v={t.type?.dtype ?? '—'} mono />
                <Row k="shape" v={formatTensorShape(t.type?.shape)} mono />
                <Row k="Elements" v={String(countElements(t))} />
                <Row k="Kind" v="Dense" />
              </>
            )}
            {s && (
              <>
                <Row k="dtype" v={s.type?.dtype ?? '—'} mono />
                <Row k="shape" v={formatTensorShape(s.type?.shape)} mono />
                <Row k="NNZ" v={String(s.csr?.indices?.length ?? 0)} />
                <Row k="Kind" v="Sparse (CSR)" />
              </>
            )}
          </Section>
          <UsedBySection tensorId={entry.id} />
          <Section label="Raw">
            <JsonView value={t ?? s ?? entry} />
          </Section>
        </ViewShell>
      </div>
    );
  }

  if (selection.kind === 'verification') {
    const idx = selection.index ?? parseInt(selection.id, 10);
    const vc = model.verification?.cases?.[idx];
    if (!vc) return <div style={styles.root}><div style={styles.empty}>Case not found</div></div>;
    const tol = model.verification?.tolerance;
    const tensors = model.tensor_entries ?? [];
    const result = verification.results[idx];
    return (
      <div style={styles.root}>
        <ViewShell key={idx} icon={<VerificationIcon result={result} />} title={vc.description || `Case ${idx + 1}`}
          badge={result?.durationMs != null ? formatDuration(result.durationMs) : undefined}>
          {tol && (
            <Section label="Tolerance">
              {tol.atol != null && <Row k="atol" v={String(scalarValue(tol.atol) ?? '—')} mono />}
              {tol.rtol != null && <Row k="rtol" v={String(scalarValue(tol.rtol) ?? '—')} mono />}
            </Section>
          )}
          {!!vc.inputs?.length && (
            <Section label={`Inputs (${vc.inputs.length})`}>
              {vc.inputs.map((ref, i) => <TensorRefRow key={i} ref_={ref} tensors={tensors} />)}
            </Section>
          )}
          {!!vc.expected_outputs?.length && (
            <Section label={`Expected Outputs (${vc.expected_outputs.length})`}>
              {vc.expected_outputs.map((ref, i) => <TensorRefRow key={i} ref_={ref} tensors={tensors} />)}
            </Section>
          )}
          <VerificationView index={idx} />
        </ViewShell>
      </div>
    );
  }

  if (selection.kind === 'warmup') {
    const idx = selection.index ?? parseInt(selection.id, 10);
    const wc = model.warmup?.cases?.[idx];
    if (!wc) return <div style={styles.root}><div style={styles.empty}>Case not found</div></div>;
    return (
      <div style={styles.root}>
        <ViewShell icon="⚡" title={wc.description || `Case ${idx + 1}`}>
          {wc.repeat != null && (
            <Section label="Settings">
              <Row k="Repeat" v={String(wc.repeat)} mono />
            </Section>
          )}
          {(wc.inputs?.length ?? 0) > 0 && (
            <Section label={`Inputs (${wc.inputs!.length})`}>
              {wc.inputs!.map((ref, i) => (
                <TensorRefRow key={i} ref_={ref} tensors={model.tensor_entries ?? []} />
              ))}
            </Section>
          )}
        </ViewShell>
      </div>
    );
  }

  if (selection.kind === 'sample_input') {
    const idx = selection.index ?? parseInt(selection.id, 10);
    const sc = model.sample_inputs?.cases?.[idx];
    if (!sc) return <div style={styles.root}><div style={styles.empty}>Case not found</div></div>;
    return (
      <div style={styles.root}>
        <ViewShell icon="▶" title={sc.description || `Sample ${idx + 1}`}>
          {(sc.inputs?.length ?? 0) > 0 && (
            <Section label={`Inputs (${sc.inputs!.length})`}>
              {sc.inputs!.map((ref, i) => (
                <TensorRefRow key={i} ref_={ref} tensors={model.tensor_entries ?? []} />
              ))}
            </Section>
          )}
        </ViewShell>
      </div>
    );
  }

  return (
    <div style={styles.root}>
      <div style={styles.content}>
        <SelectionDetails selection={selection} />
      </div>
    </div>
  );
}

// ── Shared view shell ─────────────────────────────────────────────────────────

function ViewShell({ icon, title, mono = false, badge, action, children }: {
  action?: React.ReactNode;
  icon: React.ReactNode; title: string; mono?: boolean; badge?: string; children: React.ReactNode;
}) {
  const { state: { selection } } = useApp();
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = body.current;
    if (!box || !selection?.section) return;
    const target = box.querySelector<HTMLElement>(`[data-inspector-section="${selection.section}"]`);
    if (!target) return;
    const details = target.closest('details');
    if (details) details.open = true;
    if (selection.kind === 'verification') {
      const comparison = target.querySelector('details');
      if (comparison) comparison.open = true;
    }
    // Scroll only the Inspector, even inside an embedded notebook.
    target.focus({ preventScroll: true });
    box.scrollTop += target.getBoundingClientRect().top - box.getBoundingClientRect().top - 12;
  }, [selection]);

  return (
    <div style={styles.viewShell}>
      <div style={styles.viewHeader}>
        <span style={styles.viewHeaderIcon}>{icon}</span>
        <span style={{ ...styles.viewHeaderTitle, ...(mono ? styles.mono : {}) }}>{title}</span>
        {badge && <span style={styles.viewHeaderBadge}>{badge}</span>}
        {action}
      </div>
      <div ref={body} style={styles.viewBody}>{children}</div>
    </div>
  );
}

function SelectionDetails({ selection }: { selection: Selection }) {
  const { state } = useApp();
  const { model } = state;
  if (!model) return null;

  if (selection.kind === 'function') {
    const fn = model.functions?.find(f => f.name === selection.id);
    if (!fn) return <div style={styles.notFound}>Function not found</div>;
    return (
      <Section label="Function">
        <Row k="Name" v={fn.name} mono />
        <Row k="Params" v={String(fn.parameters?.length ?? 0)} />
        <Row k="Return" v={fn.result_data_type ?? '—'} />
      </Section>
    );
  }

  return null;
}

// ── Tree info panel ───────────────────────────────────────────────────────────

import type { Tree, TreeEnsemble } from '@openmle/omle';

function TreeInfoPanel({ ensembleName, treeIndex, tree, ensemble }: {
  ensembleName: string;
  treeIndex: number;
  tree: Tree | null;
  ensemble: TreeEnsemble | null;
}) {
  const { state } = useApp();
  const [tab, setTab] = useState<'summary' | 'raw'>('summary');
  // base_scores is a TensorValue with one entry per output column, not a
  // Scalar — the old `base_score` read never matched anything on the wire.
  const baseScoresT = tvTensor(ensemble?.base_scores, state.model);
  const baseScores = baseScoresT
    ? Array.from(tensorToData(baseScoresT).data as ArrayLike<number>).map(Number)
    : null;
  const nodeCount = tree?.num_nodes ?? tree?.node_kind?.length ?? 0;
  const leafWidth = tree?.leaf_width ?? 1;

  return (
    <div style={styles.viewShell}>
      <div style={styles.viewHeader}>
        <span style={styles.viewHeaderIcon}>🌿</span>
        <span style={styles.viewHeaderTitle}>{ensemble ? `Tree #${treeIndex}` : 'Tree'}</span>
        {nodeCount > 0 && <span style={styles.viewHeaderBadge}>{nodeCount} nodes</span>}
      </div>
      <InspectorTabs tabs={['summary', 'raw']} active={tab} onChange={setTab} />
      {tab === 'summary' && (
        <div style={styles.viewBody}>
          <Section label="Tree">
            {ensemble && <Row k="Index" v={String(treeIndex)} />}
            {nodeCount > 0 && <Row k="Nodes" v={String(nodeCount)} />}
            {leafWidth > 1 && <Row k="Leaf width" v={String(leafWidth)} />}
            {tree?.task_type && tree.task_type !== 'TASK_TYPE_UNSPECIFIED' && (
              <Row k="Task" v={tree.task_type} />
            )}
          </Section>
          {ensemble && (
            <Section label="Ensemble">
              <Row k="Node" v={ensembleName} mono />
              <Row k="Total trees" v={String(ensemble.trees?.length ?? 0)} />
              {ensemble.aggregation && ensemble.aggregation !== 'AGGREGATION_UNSPECIFIED' && (
                <Row k="Aggregation" v={ensemble.aggregation} />
              )}
              {ensemble.post_transform && ensemble.post_transform !== 'POST_TRANSFORM_UNSPECIFIED' && (
                <Row k="Post-transform" v={ensemble.post_transform} />
              )}
              {ensemble.tree_group && ensemble.tree_group[treeIndex] !== undefined && (
                <Row k="Class group" v={String(ensemble.tree_group[treeIndex])} />
              )}
              {baseScores && baseScores.length > 0 && (
                <Row k="Base score" v={baseScores.join(', ')} mono />
              )}
            </Section>
          )}
        </div>
      )}
      {tab === 'raw' && (
        <div style={styles.viewBody}>
          {tree ? <JsonView value={tree} /> : <div style={styles.empty}>No tree data</div>}
        </div>
      )}
    </div>
  );
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={styles.card}>
      <div style={styles.cardLabel}>{label}</div>
      {children}
    </div>
  );
}

function Row({ k, v, mono = false }: { k: string; v: string; mono?: boolean }) {
  return (
    <div style={styles.row}>
      <span style={styles.rowKey}>{k}</span>
      <span title={v} style={{ ...styles.rowVal, ...(mono ? styles.mono : {}) }}>{v}</span>
    </div>
  );
}

function countElements(t: import('@openmle/omle').Tensor): number {
  if (t.float32_data) return t.float32_data.length;
  if (t.float64_data) return t.float64_data.length;
  if (t.int32_data) return t.int32_data.length;
  if (t.int64_data) return t.int64_data.length;
  if (t.string_data) return t.string_data.length;
  if (t.bool_data) return t.bool_data.length;
  return 0;
}

// ── Tensor usage scanner ──────────────────────────────────────────────────────

type TensorUsage =
  | { kind: 'verification'; index: number; label: string; role: string }
  | { kind: 'warmup';       index: number; label: string }
  | { kind: 'sample_input'; index: number; label: string }
  | { kind: 'node';         id: string;    label: string };

function hasTensorRef(obj: unknown, id: string): boolean {
  if (!obj || typeof obj !== 'object') return false;
  if (Array.isArray(obj)) return obj.some(v => hasTensorRef(v, id));
  const o = obj as Record<string, unknown>;
  if (typeof o['id'] === 'string' && o['id'] === id) return true;
  return Object.values(o).some(v => hasTensorRef(v, id));
}

function findTensorUsages(model: import('@openmle/omle').OMLEModel, tensorId: string): TensorUsage[] {
  const usages: TensorUsage[] = [];

  model.verification?.cases?.forEach((c, i) => {
    const inIn = c.inputs?.some(r => r.id === tensorId);
    const inOut = c.expected_outputs?.some(r => r.id === tensorId);
    if (inIn) usages.push({ kind: 'verification', index: i, label: c.description ?? `Case ${i + 1}`, role: 'input' });
    if (inOut) usages.push({ kind: 'verification', index: i, label: c.description ?? `Case ${i + 1}`, role: 'expected output' });
  });

  model.warmup?.cases?.forEach((c, i) => {
    if (c.inputs?.some(r => r.id === tensorId))
      usages.push({ kind: 'warmup', index: i, label: c.description || `Case ${i + 1}` });
  });

  model.sample_inputs?.cases?.forEach((c, i) => {
    if (c.inputs?.some(r => r.id === tensorId))
      usages.push({ kind: 'sample_input', index: i, label: c.description || `Sample ${i + 1}` });
  });

  model.nodes?.forEach(node => {
    if (hasTensorRef(node, tensorId))
      usages.push({ kind: 'node', id: node.name, label: node.name });
  });

  return usages;
}

function UsedBySection({ tensorId }: { tensorId: string }) {
  const { state, dispatch, verification } = useApp();
  const { model } = state;
  if (!model) return null;
  const usages = findTensorUsages(model, tensorId);
  if (usages.length === 0) return null;

  const go = (u: TensorUsage) => {
    if (u.kind === 'node')
      dispatch({ type: 'SET_SELECTION', selection: { kind: 'node', id: u.id } });
    else
      dispatch({ type: 'SET_SELECTION', selection: { kind: u.kind, id: String(u.index), index: u.index } });
  };

  const icon = { warmup: '⚡', sample_input: '▶', node: '⚙' };

  return (
    <Section label={`References (${usages.length})`}>
      {usages.map((u, i) => (
        <button key={i} style={styles.usageRow} onClick={() => go(u)}>
          <span style={styles.usageIcon}>{u.kind === 'verification'
            ? <VerificationIcon result={verification.results[u.index]} /> : icon[u.kind]}</span>
          <span style={styles.usageLabel}>{u.label}</span>
          {'role' in u && <span style={styles.usageRole}>{u.role}</span>}
        </button>
      ))}
    </Section>
  );
}


// ── Verification / warmup / sample helpers ────────────────────────────────────

function TensorRefRow({ ref_, tensors }: {
  ref_: import('@openmle/omle').TensorRef;
  tensors: import('@openmle/omle').TensorEntry[];
}) {
  const { dispatch } = useApp();
  const entry = tensors.find(te => te.id === ref_.id);
  const t = entry?.dense;
  const s = entry?.sparse;
  const dtype = t?.type?.dtype ?? s?.type?.dtype ?? '—';
  const shape = (t ?? s)?.type?.shape;
  const count = t ? countElements(t) : (s?.csr?.indices?.length ?? 0);
  return (
    <div style={styles.tensorRefRow}>
      <button
        style={styles.tensorRefLink}
        onClick={() => dispatch({ type: 'SET_SELECTION', selection: { kind: 'tensor', id: ref_.id } })}
        title={`Go to tensor ${ref_.id}`}
      >
        <span style={styles.tensorRefLinkIcon}>▦</span>
        {ref_.id}
      </button>
      {entry && (
        <div style={styles.tensorRefMeta}>
          <span style={styles.tensorRefChip}>{dtype}</span>
          <span style={styles.tensorRefShape}>{formatTensorShape(shape)}</span>
          <span style={styles.tensorRefCount}>{count} elements</span>
        </div>
      )}
      {!entry && <div style={styles.tensorRefMissing}>tensor not found</div>}
    </div>
  );
}

// ── Target view ───────────────────────────────────────────────────────────────

function TargetView({ target }: { target: import('@openmle/omle').Target }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 20px 10px', borderBottom: '1px solid var(--t-border)', flexShrink: 0 }}>
        <span style={{ fontSize: FONT.title, color: 'var(--t-text3)' }}>◎</span>
        <span style={{ fontFamily: 'monospace', fontSize: FONT.title, color: 'var(--t-text)' }}>{target.name}</span>
        {target.type?.shape && target.type.shape.length > 0 && (
          <span style={{ fontSize: FONT.caption, background: 'var(--t-chip)', border: '1px solid var(--t-frame)', borderRadius: 10, padding: '2px 8px', color: 'var(--t-text3)', fontFamily: 'monospace' }}>
            {target.type.shape.length}D
          </span>
        )}
        {target.kind && target.kind !== 'TARGET_KIND_UNSPECIFIED' && (
          <span style={{ fontSize: FONT.caption, background: 'var(--t-chip)', border: '1px solid var(--t-frame)', borderRadius: 10, padding: '2px 8px', color: 'var(--t-accent)' }}>
            {target.kind}
          </span>
        )}
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px' }}>
        {target.description && <p style={{ color: 'var(--t-text3)', fontSize: 13, lineHeight: 1.6, marginBottom: 16 }}>{target.description}</p>}

        <Section label="Tensor type">
          <Row k="dtype" v={target.type?.dtype ?? '—'} mono />
          {target.type?.shape && (
            <Row k="shape" v={`[${target.type.shape.map((d: number | string) => Number(d) <= 0 ? 'N' : d).join(', ')}]`} mono />
          )}
        </Section>

        {target.measure_level && target.measure_level !== 'MEASURE_LEVEL_UNSPECIFIED' && (
          <Section label="Measure level">
            <Row k="level" v={target.measure_level} />
          </Section>
        )}

        {target.class_labels && target.class_labels.length > 0 && (
          <Section label={`Class labels (${target.class_labels.length})`}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {target.class_labels.map((lbl, i) => (
                <span key={i} style={{ background: 'var(--t-bg)', border: '1px solid var(--t-frame)', borderRadius: 4, padding: '2px 8px', fontFamily: 'monospace', fontSize: FONT.body, color: 'var(--t-text2)' }}>
                  {String(lbl?.string_value ?? lbl?.double_value ?? lbl?.float_value ?? lbl?.int_value ?? '?')}
                </span>
              ))}
            </div>
          </Section>
        )}

        <Section label="Raw">
          <JsonView value={target} />
        </Section>
      </div>
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const styles: Record<string, React.CSSProperties> = {
  root: { minHeight: 0, display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', background: 'var(--t-bg)' },
  panelTitle: {
    display: 'flex', alignItems: 'center',
    height: 'var(--toolbar-height, 38px)',
    padding: '0 14px',
    fontSize: FONT.small,
    fontWeight: 700,
    letterSpacing: '0.08em',
    textTransform: 'uppercase',
    color: 'var(--t-muted)',
    borderBottom: '1px solid var(--t-line)',
    flexShrink: 0,
  },
  navBtns: { display: 'flex', alignItems: 'center', gap: 2, marginLeft: 'auto' },
  navBtn: {
    background: 'none', border: 'none', cursor: 'pointer',
    color: 'var(--t-text3)', fontSize: 13, padding: '0 4px',
    lineHeight: 1, borderRadius: 3, fontFamily: 'inherit',
  },
  viewShell: { display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' },
  viewHeader: { display: 'flex', alignItems: 'center', gap: 8, padding: '14px 20px 10px', borderBottom: '1px solid var(--t-border)', flexShrink: 0 },
  viewHeaderIcon: { fontSize: 14, color: 'var(--t-text3)', flexShrink: 0 },
  viewHeaderTitle: { fontSize: FONT.title, fontWeight: 700, color: 'var(--t-text)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const },
  viewHeaderBadge: { fontSize: FONT.caption, background: 'var(--t-chip)', border: '1px solid var(--t-frame)', borderRadius: 10, padding: '2px 8px', color: 'var(--t-text3)', fontFamily: 'monospace', flexShrink: 0 },
  viewBody: { flex: 1, overflowY: 'auto', padding: '16px 20px', borderTop: '1px solid var(--t-border)' },
  content: { flex: 1, overflowY: 'auto', padding: '10px 14px', borderTop: '1px solid var(--t-border)' },
  empty: { padding: 14, color: 'var(--t-muted)', fontSize: FONT.body },
  notFound: { color: 'var(--t-muted)', fontSize: FONT.body, padding: 14 },
  card: { background: 'var(--t-surface)', border: '1px solid var(--t-frame)', borderRadius: 8, padding: '12px 14px', marginBottom: 12 },
  cardLabel: { fontSize: FONT.small, fontWeight: 600, color: 'var(--t-text4)', marginBottom: 8 },
  row: { display: 'flex', gap: 8, marginBottom: 4, fontSize: FONT.body },
  rowKey: { color: 'var(--t-text4)', width: 64, flexShrink: 0, fontSize: FONT.small },
  rowVal: { color: 'var(--t-text2)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  mono: { fontFamily: 'monospace', fontSize: FONT.body },
  usageRow: {
    display: 'flex', alignItems: 'center', gap: 6, width: '100%',
    background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left' as const,
    padding: '4px 2px', borderRadius: 4, fontSize: FONT.body, color: 'var(--t-text2)',
  },
  usageIcon: { fontSize: FONT.small, color: 'var(--t-text4)', flexShrink: 0, width: 14, textAlign: 'center' as const },
  usageLabel: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const, fontFamily: 'monospace', fontSize: FONT.body, color: 'var(--t-accent)' },
  usageRole: { fontSize: FONT.caption, color: 'var(--t-muted)', flexShrink: 0 },
  tensorRefRow: { marginBottom: 6, paddingBottom: 6, borderBottom: '1px solid var(--t-frame)' },
  tensorRefLink: {
    display: 'flex', alignItems: 'center', gap: 5, width: '100%',
    background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left' as const,
    fontFamily: 'monospace', fontSize: FONT.body, color: 'var(--t-accent)', marginBottom: 3, padding: 0,
  },
  tensorRefLinkIcon: { color: 'var(--t-text4)', fontSize: FONT.caption, flexShrink: 0 },
  tensorRefMeta: { display: 'flex', alignItems: 'center', gap: 6 },
  tensorRefChip: { fontSize: FONT.caption, padding: '1px 5px', borderRadius: 4, background: 'var(--t-chip)', border: '1px solid var(--t-frame)', color: 'var(--t-accent)', fontFamily: 'monospace', flexShrink: 0 },
  tensorRefShape: { fontSize: FONT.body, fontFamily: 'monospace', color: 'var(--t-text3)' },
  tensorRefCount: { fontSize: FONT.caption, color: 'var(--t-muted)' },
  tensorRefMissing: { fontSize: FONT.caption, color: 'var(--t-err)', fontStyle: 'italic' },
};
