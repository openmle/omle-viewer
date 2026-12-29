import type { Node, OMLEModel } from '@openmle/omle';
import type { Selection } from './state.ts';
import { inputFeatureRows, modelFeatures } from './modelFeatures.ts';
import { compositePorts, getBodyType } from './components/graph/layout.ts';

export interface SearchItem {
  selection: Selection;
  label: string;
  context: string;
  keywords: string;
}

export function indexModel(model: OMLEModel): SearchItem[] {
  const items: SearchItem[] = [];
  function add(selection: Selection, detail = '', label = selection.id) {
    const context = [...(selection.compositePath ?? []), detail].filter(Boolean).join(' / ');
    const keywords = [label, selection.id, selection.kind, context].join(' ').toLowerCase();
    items.push({ selection, label, context, keywords });
  }

  function visit(nodes: Node[], compositePath?: string[]) {
    for (const node of nodes) {
      add({ kind: 'node', id: node.name, compositePath }, getBodyType(node) ?? '');
      if (!node.composite) continue;
      const path = [...(compositePath ?? []), node.name];
      visit(node.composite.nodes ?? [], path);
      const { inputs, outputs } = compositePorts(node);
      for (const kind of ['input', 'output'] as const) {
        for (const { internal, external } of kind === 'input' ? inputs : outputs) {
          add({ kind, id: internal, compositePath: path }, internal === external ? '' : internal, external);
        }
      }
    }
  }

  visit(model.nodes ?? []);
  for (const input of model.inputs ?? []) add({ kind: 'input', id: input.name });
  for (const output of model.outputs ?? []) add({ kind: 'output', id: output.name });
  for (const [source, rows] of inputFeatureRows(modelFeatures(model))) {
    for (const { name, globalIndex } of rows) add({ kind: 'feature', id: name, index: globalIndex }, source);
  }
  model.tensor_entries?.forEach(({ id }, index) => add({ kind: 'tensor', id, index }));
  return items;
}

export function searchModel(items: SearchItem[], query: string): SearchItem[] {
  const text = query.trim().toLowerCase();
  if (!text) return items;
  const terms = text.split(/\s+/);
  const exact = [], prefix = [], other = [];
  for (const item of items) {
    const label = item.label.toLowerCase();
    if (label === text) exact.push(item);
    else if (label.startsWith(text)) prefix.push(item);
    else if (terms.every(term => item.keywords.includes(term))) other.push(item);
  }
  return [...exact, ...prefix, ...other];
}
