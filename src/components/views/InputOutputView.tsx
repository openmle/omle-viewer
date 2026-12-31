import { FONT } from '../typography.ts';
import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { scalarValue, type InputSpec, type OutputSpec, type Feature } from '@openmle/omle';
import { JsonView } from '../shared/JsonView.tsx';
import { InspectorTabs } from '../shared/InspectorTabs.tsx';
import { OutputFields } from '../shared/OutputFields.tsx';
import { FEATURE_PREVIEW_SIZE, type InputFeatureRow } from '../../modelFeatures.ts';
import type { Selection } from '../../state.ts';

export function InputOutputView({
  spec, kind, internalName, features = [], selectedFeature,
}: {
  spec: InputSpec | OutputSpec;
  kind: 'input' | 'output';
  internalName?: string;
  features?: InputFeatureRow[];
  selectedFeature?: Selection;
}) {
  const role = 'role' in spec ? spec.role : undefined;
  const type = spec.type;
  const compositeOutput = kind === 'output' && internalName !== undefined;
  const [tab, setTab] = useState<'summary' | 'raw'>('summary');
  const featureListId = useId();
  const selectedIndex = selectedFeature ? features.findIndex(({ name, globalIndex }) =>
    selectedFeature.id === name && (selectedFeature.index === undefined || selectedFeature.index === globalIndex)) : -1;
  // A new search selection must reveal its row, even after Show less.
  const [override, setOverride] = useState<{ selection?: Selection; expanded: boolean }>();
  const expanded = override && override.selection === selectedFeature
    ? override.expanded : selectedIndex >= FEATURE_PREVIEW_SIZE;
  const longList = features.length > FEATURE_PREVIEW_SIZE;
  const visibleFeatures = longList && !expanded ? features.slice(0, FEATURE_PREVIEW_SIZE) : features;
  const content = useRef<HTMLDivElement>(null);
  const highlight = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    // Keep the host notebook in place when a search highlights a distant column.
    const list = content.current;
    if (!list) return;
    if (!highlight.current) {
      list.scrollTop = 0;
      return;
    }
    const bounds = list.getBoundingClientRect();
    const row = highlight.current.getBoundingClientRect();
    if (row.top < bounds.top || row.height > bounds.height) list.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
  }, [spec, selectedFeature]);

  return (
    <div style={styles.root}>
      <div style={styles.header}>
        <span style={styles.arrow}>{kind === 'input' ? '→' : '←'}</span>
        <span style={styles.name}>{spec.name}</span>
        {type?.shape && type.shape.length > 0 && (
          <span style={styles.rank}>{type.shape.length}D</span>
        )}
        {role && role !== 'OUTPUT_ROLE_UNSPECIFIED' && <span style={styles.role}>{role}</span>}
      </div>

      {compositeOutput && <InspectorTabs tabs={['summary', 'raw']} active={tab} onChange={setTab} />}
      <div ref={content} hidden={compositeOutput && tab === 'raw'}
        style={compositeOutput ? styles.tabContent : styles.content}>
        {spec.description && <p style={styles.desc}>{spec.description}</p>}

        {internalName && internalName !== spec.name && (
          <Section label={kind === 'input' ? 'Input Alias' : 'Output Alias'}>
            <PropGrid>
              <Prop k="External name" v={spec.name} />
              <Prop k="Internal name" v={internalName} />
            </PropGrid>
          </Section>
        )}

        <Section label="Tensor type">
          <PropGrid>
            <Prop k="dtype" v={type?.dtype ?? '—'} />
            <Prop k="shape" v={type?.shape ? `[${type.shape.map(d => d <= 0 ? 'N' : d).join(', ')}]` : '—'} />
          </PropGrid>
          {'field_names' in spec && <OutputFields key={spec.name} output={spec.name} names={spec.field_names} />}
        </Section>

        {'binding' in spec && spec.binding && (
          <Section label="Binding">
            <PropGrid>
              {spec.binding.target_name && <Prop k="target" v={spec.binding.target_name} />}
              {spec.binding.rank !== undefined && <Prop k="rank" v={String(spec.binding.rank)} />}
              {spec.binding.values && spec.binding.values.length > 0 && (
                <Prop k="values" v={spec.binding.values.map(v =>
                  v?.string_value ?? v?.double_value ?? v?.float_value ?? v?.int_value ?? '?',
                ).join(', ')} />
              )}
            </PropGrid>
          </Section>
        )}

        {spec.attributes && Object.keys(spec.attributes).length > 0 && (
          <Section label="Attributes">
            <PropGrid>
              {Object.entries(spec.attributes).map(([k, v]) => (
                <Prop key={k} k={k} v={v} />
              ))}
            </PropGrid>
          </Section>
        )}

        {features.length > 0 && (
          <Section label={<>
            Features ({features.length})
            {longList && <button style={styles.featureToggle} aria-controls={featureListId}
              aria-expanded={expanded} onClick={() => setOverride({ selection: selectedFeature, expanded: !expanded })}>
              {expanded ? 'Show less' : 'Show all'}
            </button>}
          </>}>
            <ol id={featureListId} style={styles.features} aria-label="Input features">
              {visibleFeatures.map(({ feature, name }, i) => {
                const level = feature.measure_level === 'MEASURE_LEVEL_UNSPECIFIED' ? undefined : feature.measure_level;
                const count = feature.domain?.discrete?.values?.length ?? 0;
                const active = i === selectedIndex;
                return (
                  <li key={i} ref={active ? highlight : undefined} aria-current={active || undefined}
                    style={{ ...styles.featureRow, ...(active && styles.featureRowActive) }}>
                    <div style={styles.featureHeader}>
                      {features.length > 1 && <span style={styles.featureIndex}>{i}</span>}
                      <span style={styles.featureName}>{name}</span>
                      {(level || count > 0) && (
                        <span style={styles.featureChip}>
                          {level}
                          {count > 0 && <span title={count === 1 ? '1 category' : `${count} categories`}>
                            {level ? ` (${count})` : count}
                          </span>}
                        </span>
                      )}
                    </div>
                    <FeatureDetails feature={feature} />
                  </li>
                );
              })}
            </ol>
          </Section>
        )}

        {!compositeOutput && (
          <Section label="Raw">
            <JsonView value={spec} defaultDepth={longList ? 1 : 2} />
          </Section>
        )}
      </div>
      {compositeOutput && tab === 'raw' && (
        <div style={styles.tabContent}>
          <JsonView value={spec} />
        </div>
      )}
    </div>
  );
}

function FeatureDetails({ feature }: { feature: Feature }) {
  const values = feature.domain?.discrete?.values ?? [];
  const intervals = feature.domain?.continuous?.intervals ?? [];
  const policies = [
    ['Missing', feature.missing_value_policy, feature.missing_replacement_value],
    ['Invalid', feature.invalid_value_policy, feature.invalid_replacement_value],
    ['Outliers', feature.outlier_value_policy, undefined],
  ] as const;
  return (
    <>
      {feature.description && <div>{feature.description}</div>}
      {intervals.map((interval, i) => {
        const left = interval.closure?.startsWith('CLOSED_') ? '[' : '(';
        const right = interval.closure?.endsWith('_CLOSED') ? ']' : ')';
        return <code key={i}>{left}{String(scalarValue(interval.left_margin) ?? '−∞')}, {String(scalarValue(interval.right_margin) ?? '∞')}{right}</code>;
      })}
      {values.length > 0 && (
        <div style={styles.domainValues}>
          {values.map(({ value, description }, i) => (
            <code key={i} title={description} style={styles.domainValue}>{String(scalarValue(value) ?? '?')}</code>
          ))}
        </div>
      )}
      {policies.some(([, policy]) => policy) && (
        <PropGrid>
          {policies.map(([label, policy, replacement]) => {
            if (!policy) return null;
            const action = policy.endsWith('_AS_VALUE') && replacement
              ? 'replace with ' + JSON.stringify(scalarValue(replacement))
              : policy.slice(policy.indexOf('_') + 1).toLowerCase().replace(/_/g, ' ');
            return <Prop key={label} k={label} v={action} />;
          })}
        </PropGrid>
      )}
    </>
  );
}

function Section({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div style={styles.card}>
      <div style={styles.cardLabel}>{label}</div>
      {children}
    </div>
  );
}

function PropGrid({ children }: { children: React.ReactNode }) {
  return <div style={styles.propGrid}>{children}</div>;
}

function Prop({ k, v }: { k: string; v: string | number }) {
  return (
    <>
      <span style={styles.pk}>{k}</span>
      <span style={styles.pv}>{v}</span>
    </>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: { display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' },
  header: {
    display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8,
    padding: '14px 20px 10px', borderBottom: '1px solid var(--t-border)', flexShrink: 0,
  },
  arrow: { fontSize: 14, color: 'var(--t-text3)' },
  name: { overflowWrap: 'anywhere', fontFamily: 'monospace', fontSize: FONT.title, color: 'var(--t-text)' },
  rank: {
    fontSize: FONT.caption, background: 'var(--t-chip)', border: '1px solid var(--t-frame)',
    borderRadius: 10, padding: '2px 8px', color: 'var(--t-text3)', fontFamily: 'monospace',
  },
  role: {
    fontSize: FONT.caption, background: 'var(--t-chip)', border: '1px solid var(--t-frame)',
    borderRadius: 10, padding: '2px 8px', color: 'var(--t-accent)',
  },
  content: { flex: 1, overflowY: 'auto', padding: '16px 20px' },
  tabContent: { flex: 1, overflowY: 'auto', padding: 16, borderTop: '1px solid var(--t-border)' },
  desc: { color: 'var(--t-text3)', fontSize: 13, lineHeight: 1.6, marginBottom: 16 },
  card: { background: 'var(--t-surface)', border: '1px solid var(--t-frame)', borderRadius: 8, padding: '12px 14px', marginBottom: 12 },
  cardLabel: {
    display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4,
    fontSize: FONT.small, fontWeight: 600, color: 'var(--t-text4)', marginBottom: 8,
  },
  featureToggle: {
    marginLeft: 'auto', padding: '4px 0', background: 'none', border: 0,
    color: 'var(--t-accent)', cursor: 'pointer', fontSize: FONT.small,
  },
  propGrid: {
    display: 'grid', gridTemplateColumns: 'fit-content(45%) minmax(0, 1fr)', overflowWrap: 'anywhere', gap: '4px 16px', fontSize: FONT.body,
  },
  pk: { color: 'var(--t-accent)' },
  pv: { color: 'var(--t-text2)', fontFamily: 'monospace', fontSize: FONT.body },
  features: { margin: 0, padding: 0, listStyle: 'none' },
  featureRow: {
    display: 'grid', gap: 5, padding: '7px 4px', borderBottom: '1px solid var(--t-line)',
    fontSize: FONT.small, color: 'var(--t-text3)', overflowWrap: 'anywhere',
  },
  featureRowActive: { background: 'var(--t-active)', borderRadius: 4 },
  featureHeader: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  featureIndex: { fontFamily: 'monospace', fontSize: FONT.caption, color: 'var(--t-muted)' },
  featureName: { fontFamily: 'monospace', fontSize: FONT.body, color: 'var(--t-text2)' },
  featureChip: {
    marginLeft: 'auto', fontSize: FONT.caption, padding: '1px 5px', borderRadius: 8,
    background: 'var(--t-chip)', border: '1px solid var(--t-frame)', color: 'var(--t-accent)',
  },
  domainValues: { display: 'flex', flexWrap: 'wrap', gap: 4, maxHeight: 100, overflowY: 'auto' },
  domainValue: { background: 'var(--t-chip)', borderRadius: 3, padding: '2px 5px' },
};
