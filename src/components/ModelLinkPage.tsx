import { fileNameFromUrl } from '../modelUrl.ts';
import { OMLEIconHtml } from './shared/OMLEIcon.tsx';
import './ModelLinkPage.css';

interface Props {
  url: string;
  error?: string;
  onRetry: () => void;
  onBack: () => void;
}

export function ModelLinkPage({ url, error, onRetry, onBack }: Props) {
  const name = fileNameFromUrl(url);
  return <main className="model-link-page">
    <div>
      <div className="model-link-brand"><OMLEIconHtml size={24} /> OMLE Viewer</div>
      <div role={error ? 'alert' : 'status'}>
        <h1>{error ? 'Couldn’t open model' : 'Opening model…'}</h1>
        {name !== 'model' && <p className="model-link-name">{name}</p>}
        {error
          ? <p className="model-link-error">{error}</p>
          : <div className="model-link-progress" role="progressbar" aria-label="Opening model" />}
      </div>
      <div className="model-link-actions">
        {error && <button onClick={onRetry}>Try again</button>}
        <button onClick={onBack}>Back to welcome</button>
      </div>
    </div>
  </main>;
}
