import { useId, useState } from 'react';
import './OutputFields.css';

const PREVIEW = 5;

export function OutputFields({ output, names }: { output: string; names?: string[] }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  if (!names?.length) return null;

  const visible = expanded ? names : names.slice(0, PREVIEW);
  const action = expanded ? 'Show less' : 'Show all';
  return (
    <div className="output-fields">
      <ol id={id} start={0} aria-label={'Field names for ' + output}
        style={{ paddingLeft: (String(names.length - 1).length + 3) + 'ch' }}>
        {visible.map((name, index) => <li key={index}>{name || '—'}</li>)}
      </ol>
      {names.length > PREVIEW && (
        <button type="button" aria-controls={id} aria-expanded={expanded}
          aria-label={action + ' field names for ' + output} onClick={() => setExpanded(value => !value)}>
          {action}
        </button>
      )}
    </div>
  );
}
