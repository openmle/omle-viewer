import type { ReactNode } from 'react';
import './SampleToolbar.css';

interface Props {
  samples: readonly { description?: string }[];
  index: number;
  onSelect: (index: number) => void;
  onReset: () => void;
  onGenerate?: () => void;
  generateDisabled?: boolean;
  source?: ReactNode;
  children: ReactNode;
}

export function SampleToolbar({ samples, index, onSelect, onReset, onGenerate, generateDisabled, source, children }: Props) {
  const description = samples[index]?.description;
  return (
    <div className="sample-toolbar">
      {source ?? (samples.length > 0 && <>
        <button title="Previous sample" aria-label="Previous sample" disabled={index <= 0}
          onClick={() => onSelect(index - 1)}>←</button>
        <span title={description}>Sample {index + 1}/{samples.length}</span>
        <button title="Next sample" aria-label="Next sample" disabled={index + 1 >= samples.length}
          onClick={() => onSelect(index + 1)}>→</button>
        {description && <span className="sample-description" title={description}>{description}</span>}
      </>)}
      <button title={source ? 'Restore verification inputs' : samples.length ? 'Restore this sample' : 'Restore initial values'} onClick={onReset}>Reset</button>
      {onGenerate && <button title="Generate a random input and run inference" aria-label="Generate"
        disabled={generateDisabled} onClick={onGenerate}>
        ⚄<span className="generate-label"> Generate</span>
      </button>}
      <div className="sample-actions">{children}</div>
    </div>
  );
}
