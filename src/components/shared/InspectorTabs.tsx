import { FONT } from '../typography.ts';

interface Props<T extends string> {
  tabs: readonly T[];
  active: T;
  onChange: (tab: T) => void;
}

export function InspectorTabs<T extends string>({ tabs, active, onChange }: Props<T>) {
  return (
    <div style={styles.tabBar}>
      {tabs.map(tab => (
        <button
          type="button"
          key={tab}
          aria-pressed={active === tab}
          style={{ ...styles.tab, ...(active === tab && styles.tabActive) }}
          onClick={() => onChange(tab)}
        >
          {tab.charAt(0).toUpperCase() + tab.slice(1)}
        </button>
      ))}
    </div>
  );
}

const styles = {
  tabBar: { display: 'flex', overflowX: 'auto', gap: 2, padding: '6px 16px 0', flexShrink: 0 },
  tab: { background: 'none', border: 'none', borderBottom: '2px solid transparent', cursor: 'pointer', color: 'var(--t-text4)', fontSize: FONT.small, padding: '4px 10px 4px', fontWeight: 500 },
  tabActive: { color: 'var(--t-accent2)', borderBottom: '2px solid var(--t-accent)' },
} as const;
