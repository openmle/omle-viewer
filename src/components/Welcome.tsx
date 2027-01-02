import { useEffect, useState } from 'react';
import { useApp } from '../App.tsx';
import { bundledCatalog, EXAMPLES_REPO, EXAMPLES_ROOT, fetchCatalog, PAGE_SIZE } from '../exampleCatalog.ts';
import { fileNameFromUrl } from '../modelUrl.ts';
import { modelIcon } from './shared/ModelIcon.tsx';
import { shortcuts } from './shortcuts.ts';
import './Welcome.css';

const icons = {
  upload: 'M6 15v5h12v-5M12 15V3M7 8l5-5 5 5',
  folder: 'M3 19V5h7l2 2h9v3M3 19l3-8h16l-3 8Z',
  json: 'M9 3H7q-2 0-2 2v5l-2 2 2 2v5q0 2 2 2h2M15 3h2q2 0 2 2v5l2 2-2 2v5q0 2-2 2h-2',
  link: 'M10 14l4-4M8 11l-3 3a4 4 0 0 0 6 6l3-3M16 13l3-3a4 4 0 0 0-6-6l-3 3',
  external: 'M14 4h6v6M20 4L10 14M10 5H4v15h15v-6',
  refresh: 'M20 5v5h-5M4 19v-5h5M20 10a8 8 0 0 0-15-2M4 14a8 8 0 0 0 15 2',
  next: 'M9 5l7 7-7 7', previous: 'M15 5l-7 7 7 7', arrow: 'M4 12h16m-6-6 6 6-6 6',
  Classification: 'M9 2h6v6H9zM12 8v4m-7 4v-4h14v4M2 16h6v6H2zm14 0h6v6h-6z',
  Regression: 'M3 3v18h18M7 15l5-6 3 2 6-8',
  Clustering: 'M5 6h5v5H5zM14 3h6v6h-6zM9 15h6v6H9z',
  Ranking: 'M4 20v-8h5v8M9 20V4h6v16M15 20v-5h5v5M2 20h20',
  'Anomaly detection': 'M19 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM17 16l5 5M11 6v5m0 3h.01',
  'Association rules': 'M5 3v12a4 4 0 0 0 4 4h11M5 9h15m-3-3 3 3-3 3m0 4 3 3-3 3',
};

function Icon({ name }: { name: string }) {
  const d = Object.prototype.hasOwnProperty.call(icons, name) ? icons[name as keyof typeof icons] : icons.folder;
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}

// Remember the last page when returning from the graph. Storage may be disabled in iframes.
const POSITION = 'omle.examples.position';
function readPosition(): [string, number] {
  try {
    const [task, page] = JSON.parse(sessionStorage.getItem(POSITION) ?? '[]');
    if (typeof task === 'string' && Number.isSafeInteger(page) && page >= 0) return [task, page];
  } catch { /* Start with the first task. */ }
  return ['Classification', 0];
}

function Examples() {
  const { loadUrl, pendingUrl } = useApp();
  const [catalog, setCatalog] = useState(bundledCatalog);
  const [listStatus, setListStatus] = useState<'loading' | 'current' | 'failed'>('loading');
  const [showTip, setShowTip] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [[selected, index], setPosition] = useState(readPosition);
  const tasks = [...catalog.byTask.keys()];
  const task = catalog.byTask.has(selected) ? selected : tasks[0];
  const rows = catalog.byTask.get(task)!;
  const page = Math.min(index, Math.ceil(rows.length / PAGE_SIZE) - 1);
  const start = page * PAGE_SIZE;

  function select(next: string, offset = 0) {
    setPosition([next, offset]);
    try { sessionStorage.setItem(POSITION, JSON.stringify([next, offset])); } catch { /* Optional. */ }
  }

  // Defer until after startup so notebook and deep-linked models skip the index request.
  const openingLink = !!pendingUrl;
  useEffect(() => {
    if (openingLink) return;
    const request = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const current = await fetchCatalog(request.signal, refresh > 0);
        if (!request.signal.aborted) { setCatalog(current); setListStatus('current'); }
      } catch {
        if (!request.signal.aborted) setListStatus('failed');
      }
    }, refresh ? 0 : 100);
    return () => { clearTimeout(timer); request.abort(); };
  }, [refresh, openingLink]);

  return <section aria-label="Models Catalog">
    <div className="examples-heading">
      <h2>
        <a href={EXAMPLES_REPO} target="_blank" rel="noopener noreferrer"
          title="Open openmle/omle-models on GitHub in a new tab">
          Models Catalog
        </a>
      </h2>
      <span>{catalog.count}</span>
      <div className="examples-refresh">
        <button aria-describedby="examples-refresh-tip" aria-busy={listStatus === 'loading'}
          disabled={openingLink}
          onPointerEnter={() => setShowTip(true)}
          onPointerLeave={e => { if (e.pointerType !== 'touch') setShowTip(false); }}
          onFocus={() => setShowTip(true)} onBlur={() => setShowTip(false)}
          onKeyDown={e => { if (e.key === 'Escape') setShowTip(false); }}
          onClick={e => {
            e.currentTarget.focus();
            setShowTip(true);
            if (refresh && listStatus === 'loading') return;
            setListStatus('loading');
            setRefresh(n => n + 1);
          }}>
          <Icon name="refresh" />Refresh list
        </button>
        <div id="examples-refresh-tip" role="tooltip" hidden={!showTip} aria-live="polite">
          {listStatus === 'loading' ? 'Refreshing the model catalog from GitHub…'
            : listStatus === 'current' ? `Loaded ${catalog.count} models from GitHub.`
            : catalog === bundledCatalog ? 'Showing the bundled list. Opening a model requires GitHub access.'
            : 'Could not refresh from GitHub. Showing the last available list.'}
        </div>
      </div>
    </div>
    <div className="examples">
      <nav aria-label="Browse by task">
        <div className="examples-label">Task</div>
        <select value={task} aria-label="Choose a task" onChange={e => select(e.target.value)}>
          {tasks.map(t => <option key={t} value={t}>{t} ({catalog.byTask.get(t)!.length})</option>)}
        </select>
        {tasks.map(t => <button key={t} aria-current={task === t} onClick={() => select(t)}>
          <Icon name={t} />{t}<span>{catalog.byTask.get(t)!.length}</span>
        </button>)}
      </nav>
      <div>
        <div className="examples-columns examples-label">
          <span>Dataset</span><span>Model</span><span>Framework</span><span>Notebook</span>
        </div>
        {/* Empty grid tracks keep the pager in place on a short final page. */}
        <div className="examples-page" style={{ gridTemplateRows: rows.length > PAGE_SIZE ? `repeat(${PAGE_SIZE}, 1fr)` : undefined }}>
          {rows.slice(start, start + PAGE_SIZE).map(row => {
            const url = EXAMPLES_ROOT + row.path;
            const label = `${row.dataset}, ${row.framework} ${row.model}`;
            return <div key={row.path} className="examples-row" title={row.path}>
              <span className="examples-dataset">{row.dataset}</span>
              <span className="examples-model"><span aria-hidden="true">{modelIcon(row.kind, 16)}</span>{row.model}</span>
              <span className="examples-framework">{row.framework}</span>
              <div className="examples-links">
                <a href={row.notebookUrl} target="_blank" rel="noopener noreferrer"
                  title="View notebook on GitHub" aria-label={`View notebook for ${label} on GitHub (opens in a new tab)`}>
                  <span>View</span><span>Notebook</span><Icon name="external" />
                </a>
                <button disabled={!!pendingUrl} onClick={() => void loadUrl(url)} aria-label={`Open model for ${label}`}>
                  {pendingUrl === url ? 'Opening…' : <>Open <Icon name="arrow" /></>}
                </button>
              </div>
            </div>;
          })}
        </div>
        {rows.length > PAGE_SIZE && <div className="examples-pager">
          <span aria-live="polite">{start + 1}–{Math.min(start + PAGE_SIZE, rows.length)} of {rows.length}</span>
          <button aria-label="Previous models" disabled={!page} onClick={() => select(task, page - 1)}><Icon name="previous" /></button>
          <button aria-label="Next models" disabled={start + PAGE_SIZE >= rows.length} onClick={() => select(task, page + 1)}><Icon name="next" /></button>
        </div>}
      </div>
    </div>
  </section>;
}

export function Welcome({ onOpenJson }: { onOpenJson: () => void }) {
  const { openFilePicker, loadFile, loadUrl, pendingUrl, cancelUrl } = useApp();
  const [dragging, setDragging] = useState(false);
  const [showUrl, setShowUrl] = useState(false);
  const [url, setUrl] = useState('');
  const closeUrl = () => { cancelUrl(); setShowUrl(false); };

  return <div className="welcome" data-dragging={dragging || undefined}
    onDragOver={e => { e.preventDefault(); setDragging(true); }}
    onDragLeave={e => {
      if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDragging(false);
    }}
    onDrop={e => {
      e.preventDefault();
      setDragging(false);
      const file = e.dataTransfer.files[0];
      if (file) void loadFile(file);
    }}>
    <div className="welcome-body">
      <div className="welcome-drop">
        <button className="welcome-pick" onClick={openFilePicker}>
          <Icon name="upload" />
          <span><strong>Drop a model here</strong>Supports .omle and .json files</span>
        </button>
        <div className="welcome-actions">
          <button className="welcome-primary" onClick={openFilePicker}><Icon name="folder" />Open file</button>
          <button onClick={() => { cancelUrl(); onOpenJson(); }}><Icon name="json" />Paste JSON</button>
          <button aria-expanded={showUrl} onClick={() => showUrl ? closeUrl() : setShowUrl(true)}>
            <Icon name="link" />Load from URL
          </button>
        </div>
      </div>
      {showUrl && <form className="welcome-url" onSubmit={e => {
        e.preventDefault();
        if (url.trim() && !pendingUrl) void loadUrl(url.trim());
      }} onKeyDown={e => { if (e.key === 'Escape') closeUrl(); }}>
        <input autoFocus type="url" aria-label="Model URL" value={url} placeholder="https://…/model.omle"
          disabled={!!pendingUrl} spellCheck={false} autoComplete="off" onChange={e => setUrl(e.target.value)} />
        <button className="welcome-primary" disabled={!url.trim() || !!pendingUrl} {...shortcuts.loadUrl.props}>Load</button>
        <button type="button" {...shortcuts.cancelUrl.props} onClick={closeUrl}>Cancel</button>
      </form>}
      {pendingUrl && <div className="examples-note" role="status">
        Opening {fileNameFromUrl(pendingUrl)}…
        {!showUrl && <button onClick={cancelUrl}>Cancel</button>}
      </div>}
      <Examples />
    </div>
  </div>;
}
