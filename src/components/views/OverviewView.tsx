import { Fragment, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { InputSpec, NamespaceImport, Node, OMLEModel, ValidationIssue } from '@openmle/omle';
import { useApp } from '../../App.tsx';
import { inputFeatureRows, modelFeatures, type InputFeatureRow } from '../../modelFeatures.ts';
import type { Selection } from '../../state.ts';
import { FrameworkList } from '../shared/FrameworkList.tsx';
import { nodeIcon } from '../shared/ModelIcon.tsx';
import { formatTensorShape } from '../shared/tensorValue.ts';
import { getBodyType } from './NodeView.tsx';
import { VerificationIcon, VerificationView } from './VerificationView.tsx';
import './OverviewView.css';

function formatBytes(n: number) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / (1024 * 1024)).toFixed(2) + ' MB';
}

function ImportRows({ kind, entries }: { kind: 'op' | 'fn'; entries?: NamespaceImport[] }) {
  return entries?.map(({ namespace, version }, i) => (
    <div className="overview-import" key={i}>
      <span className="overview-import-kind">{kind}</span>
      <code><BreakableName text={namespace} /></code>
      {version && <small>{version}</small>}
    </div>
  ));
}

function BreakableName({ text }: { text: string }) {
  return text.split(/([_.-])/).map((part, i) =>
    i % 2 ? <Fragment key={i}>{part}<wbr /></Fragment> : part);
}

function Metadata({ model }: { model: OMLEModel }) {
  const { state: { fileSize, fileSizeEstimated } } = useApp();
  const m = model.metadata;
  return (
    <details open>
      <summary>Metadata</summary>
      <dl className="overview-metadata">
        {m?.name && <><dt>Name</dt><dd>{m.name}</dd></>}
        {fileSize != null && <><dt>Size</dt><dd>{formatBytes(fileSize)}{fileSizeEstimated && ' est.'}</dd></>}
        {m?.version && <><dt>Version</dt><dd>{m.version}</dd></>}
        <dt>Format</dt><dd>{m?.format_version ?? '—'}</dd>
        {m?.timestamp && <><dt>Timestamp</dt><dd>{m.timestamp}</dd></>}
        {m?.producer && <><dt>Producer</dt><dd>{m.producer} {m.producer_version && <BreakableName text={m.producer_version} />}</dd></>}
        {!!m?.source_frameworks?.length && <>
          <dt>Framework</dt><dd><FrameworkList frameworks={m.source_frameworks} /></dd>
        </>}
        {!!(model.operator_imports?.length || model.function_imports?.length) && <>
          <dt>Imports</dt>
          <dd>
            <ImportRows kind="op" entries={model.operator_imports} />
            <ImportRows kind="fn" entries={model.function_imports} />
          </dd>
        </>}
      </dl>
    </details>
  );
}

// Large lists are mounted on first expansion. Keep their state when a parent closes.
const PAGE_SIZE = 50;
function Group<T>({ label, items, children }: {
  label: string; items?: T[]; children: (item: T, index: number) => ReactNode;
}) {
  const [limit, setLimit] = useState(0);
  const count = items?.length;
  if (!count) return null;
  return (
    <details onToggle={e => { if (e.currentTarget.open && !limit) setLimit(PAGE_SIZE); }}>
      <summary>{label}<span className="overview-count">{count}</span></summary>
      {limit > 0 && <div className="overview-list">
        {items.slice(0, limit).map(children)}
        {count > limit && <button className="overview-item" onClick={() => setLimit(limit + PAGE_SIZE)}>
          Show {Math.min(count - limit, PAGE_SIZE)} more
        </button>}
      </div>}
    </details>
  );
}

function Item({ selection, icon, label, badge }: {
  selection: Selection; icon: ReactNode; label?: string; badge?: string;
}) {
  const { dispatch } = useApp();
  const onGraph = ['input', 'feature', 'output', 'node'].includes(selection.kind);
  return (
    <button className="overview-item" title={label ?? selection.id}
      onClick={() => dispatch({ type: onGraph ? 'LOCATE' : 'SET_SELECTION', selection })}>
      <span className="overview-item-label">
        <span className="overview-item-icon" aria-hidden="true">{icon}</span>
        <BreakableName text={label ?? selection.id} />
      </span>
      {badge && <small>{badge}</small>}
    </button>
  );
}

function InputItem({ input, index, features = [] }: {
  input: InputSpec; index: number; features?: InputFeatureRow[];
}) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const item = <Item icon="→" selection={{ kind: 'input', id: input.name, index }} badge={input.type?.dtype} />;
  if (features.length < 2) return item;
  const label = `${expanded ? 'Hide' : 'Show'} ${features.length} features for ${input.name}`;
  return <>
    <div className="overview-input">
      {item}
      <button className="overview-feature-toggle" aria-label={label} title={label}
        aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded(!expanded)}>
        <span className="overview-count">{features.length}</span>
      </button>
    </div>
    <div id={listId} className="overview-list" hidden={!expanded}>
      {expanded && features.map(({ name: id, globalIndex: i }) =>
        <Item key={i + '/' + id} icon="ƒ" selection={{ kind: 'feature', id, index: i }} />)}
    </div>
  </>;
}

function NodeItem({ node, path = [] }: { node: Node; path?: string[] }) {
  return <>
    <Item icon={nodeIcon(node, 13)} selection={{ kind: 'node', id: node.name, compositePath: path }}
      badge={getBodyType(node)} />
    <Group label="Child nodes" items={node.composite?.nodes}>
      {child => <NodeItem key={child.name} node={child} path={[...path, node.name]} />}
    </Group>
  </>;
}

function ModelContents({ model }: { model: OMLEModel }) {
  const { inputs, targets, outputs, nodes, functions } = model;
  const features = useMemo(() => inputFeatureRows(modelFeatures(model)), [model]);
  return (
    <details open>
      <summary>Model</summary>
      <nav aria-label="Model contents">
        <Group label="Inputs" items={inputs}>
          {(input, index) => <InputItem key={input.name} input={input} index={index} features={features.get(input.name)} />}
        </Group>
        <Group label="Targets" items={targets}>
          {({ name, kind }, index) => <Item key={name} icon="◎" selection={{ kind: 'target', id: name, index }}
            badge={kind !== 'TARGET_KIND_UNSPECIFIED' ? kind : undefined} />}
        </Group>
        <Group label="Outputs" items={outputs}>
          {({ name, type }, index) => <Item key={name} icon="←" selection={{ kind: 'output', id: name, index }} badge={type?.dtype} />}
        </Group>
        <Group label="Nodes" items={nodes}>
          {node => <NodeItem key={node.name} node={node} />}
        </Group>
        <Group label="Functions" items={functions}>
          {({ name }, index) => <Item key={name} icon="λ" selection={{ kind: 'function', id: name, index }} />}
        </Group>
      </nav>
    </details>
  );
}

function EmbeddedData({ model }: { model: OMLEModel }) {
  const { verification } = useApp();
  const samples = model.sample_inputs?.cases;
  const warmup = model.warmup?.cases;
  const cases = model.verification?.cases;
  const tensors = model.tensor_entries;
  if (!samples?.length && !warmup?.length && !cases?.length && !tensors?.length) return null;
  return (
    <details open>
      <summary>Embedded data</summary>
      <nav aria-label="Embedded data">
        <Group label="Samples" items={samples}>
          {({ description }, index) => <Item key={index} icon="▶" label={description || `Sample ${index + 1}`}
            selection={{ kind: 'sample_input', id: String(index), index }} />}
        </Group>
        <Group label="Warmup" items={warmup}>
          {({ description, repeat }, index) => <Item key={index} icon="⚡" label={description || `Case ${index + 1}`}
            selection={{ kind: 'warmup', id: String(index), index }} badge={repeat != null ? '×' + repeat : undefined} />}
        </Group>
        <Group label="Verification cases" items={cases}>
          {({ description }, index) => <Item key={index} icon={<VerificationIcon result={verification.results[index]} />}
            label={description || `Case ${index + 1}`} selection={{ kind: 'verification', id: String(index), index }} />}
        </Group>
        <Group label="Tensors" items={tensors}>
          {({ id, dense, sparse }, index) => <Item key={id} icon={sparse ? '⋯' : '▦'}
            selection={{ kind: 'tensor', id, index }}
            badge={formatTensorShape((dense ?? sparse)?.type?.shape)} />}
        </Group>
      </nav>
    </details>
  );
}

function Issues({ issues }: { issues: ValidationIssue[] }) {
  if (!issues.length) return null;
  const severity = issues[0].severity;
  return <details open={severity === 'error'} className="overview-issues">
    <summary className={severity}>{issues.length} {severity}{issues.length === 1 ? '' : 's'}</summary>
    {issues.map(({ path, message }, i) => (
      <div key={i} data-inspector-section={severity + '-' + i} tabIndex={-1}>
        <code>{path}</code>{message}
      </div>
    ))}
  </details>;
}

export function OverviewView({ visible }: { visible: boolean }) {
  const { state: { model, validation, selection, showJsonEditor }, dispatch } = useApp();
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = body.current;
    if (!visible || !box || !selection?.section) return;
    const target = box.querySelector<HTMLElement>('[data-inspector-section="' + selection.section + '"]');
    if (!target) return;
    // A log link can point inside two collapsed sections. Reveal both before scrolling.
    for (let el = target.closest('details'); el; el = el.parentElement?.closest('details') ?? null) {
      el.open = true;
    }
    target.focus({ preventScroll: true });
    box.scrollTop += target.getBoundingClientRect().top - box.getBoundingClientRect().top - 12;
  }, [visible, selection]);
  if (!model) return null;
  return (
    <div ref={body} className="model-overview" hidden={!visible}>
      <Metadata model={model} />
      <div className="overview-model">
        <button className="overview-json" aria-expanded={showJsonEditor}
          title={showJsonEditor ? 'Close model JSON' : 'View model JSON'}
          onClick={() => dispatch({ type: 'SET_JSON_EDITOR', visible: !showJsonEditor })}>
          {showJsonEditor ? 'Close JSON' : 'View JSON'}
        </button>
        <ModelContents model={model} />
      </div>
      <EmbeddedData model={model} />
      <VerificationView />
      {validation && <details open={!validation.valid} data-inspector-section="validation" tabIndex={-1}>
        <summary>Validation
          <span className={!validation.valid ? 'error' : validation.warnings.length ? 'warning' : 'valid'}>
            {!validation.valid ? '✕ Invalid' : validation.warnings.length
              ? validation.warnings.length + (validation.warnings.length === 1 ? ' warning' : ' warnings') : '✓ Valid'}
          </span>
        </summary>
        {validation.valid && !validation.warnings.length && <p>No errors or warnings.</p>}
        <Issues issues={validation.errors} />
        <Issues issues={validation.warnings} />
      </details>}
    </div>
  );
}
