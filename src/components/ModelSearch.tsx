import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { OMLEModel } from '@openmle/omle';
import type { Selection } from '../state.ts';
import { indexModel, searchModel } from '../modelSearch.ts';
import { shortcuts } from './shortcuts.ts';
import './ModelSearch.css';

interface ModelSearchProps {
  model: OMLEModel;
  onPick: (selection: Selection) => void;
  onDismiss: () => void;
}

export function ModelSearch({ model, onPick, onDismiss }: ModelSearchProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const items = useMemo(() => indexModel(model), [model]);
  const matches = useMemo(() => searchModel(items, query), [items, query]);
  const results = matches.slice(0, 100);

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  useLayoutEffect(() => {
    // Scroll only the list, so navigating results never shifts a host notebook.
    const box = list.current;
    const row = box?.children[active];
    if (!box || !row) return;
    const bounds = box.getBoundingClientRect();
    const item = row.getBoundingClientRect();
    if (item.top < bounds.top) box.scrollTop += item.top - bounds.top;
    else if (item.bottom > bounds.bottom) box.scrollTop += item.bottom - bounds.bottom;
  }, [active, query]);

  function handleKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || !results.length) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      onPick(results[active].selection);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      setActive(i => (i + delta + results.length) % results.length);
    }
  }

  return (
    <dialog ref={dialog} className="model-search" aria-label="Search model"
      onCancel={onDismiss} onClick={e => { if (e.target === e.currentTarget) onDismiss(); }}>
      <div className="search-field">
        <input role="combobox" aria-label="Search model" aria-expanded="true" aria-autocomplete="list"
          aria-controls="model-results" aria-activedescendant={results.length ? `match-${active}` : undefined}
          placeholder="Find nodes, inputs, outputs, features or tensors"
          value={query} onChange={e => { setQuery(e.target.value); setActive(0); }} onKeyDown={handleKey} />
        <button className="canvas-action" {...shortcuts.closeSearch.props} onClick={onDismiss}>✕</button>
      </div>
      <div role="listbox" aria-label="Matches" id="model-results" ref={list}>
        {results.map(({ selection, label, context }, i) => (
          <div key={i} role="option" id={`match-${i}`} aria-selected={i === active}
            onClick={() => onPick(selection)} onMouseMove={() => setActive(i)}>
            <span className="search-kind">{selection.kind}</span>
            <span className="search-detail">
              <span className="search-name">{label}</span>
              {context && <span className="search-context">{context}</span>}
            </span>
          </div>
        ))}
      </div>
      <div className="search-footer">
        <span role="status">{matches.length > 100 ? `First 100 of ${matches.length}` :
          matches.length ? `${matches.length} ${matches.length === 1 ? 'result' : 'results'}` : 'No matches'}</span>
        <span>{shortcuts.navigate.key} Navigate · {shortcuts.open.key} Open · {shortcuts.closeSearch.key} Close</span>
      </div>
    </dialog>
  );
}
