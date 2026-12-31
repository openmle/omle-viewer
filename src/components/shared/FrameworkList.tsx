import type { SourceFramework } from '@openmle/omle';

export function FrameworkList({ frameworks }: { frameworks: SourceFramework[] }) {
  return (
    <span style={{ display: 'grid', gap: 4, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
      {frameworks.map(({ name, version, role }, i) => (
        <span key={i}>
          {name}{version && ` ${version}`}{role && ` (${role})`}
        </span>
      ))}
    </span>
  );
}
