import type { NameRef, Node, OMLEModel } from '@openmle/omle';
import { viewerKind } from './modelViewer.ts';
import { attributeValues, type SourceSlot } from './transformations.ts';

function vocabulary(model: OMLEModel, node: Node) {
  return attributeValues(model, node, 'vocabulary').map(value => String(value ?? ''));
}

export function tokenCounts(model: OMLEModel, node: Node, slots: SourceSlot[]) {
  const terms = vocabulary(model, node);
  const binary = node.attributes?.find(a => a.name === 'binary')?.b ?? false;
  const indices = new Map(terms.map((term, i) => [term, i]));
  const counts = new Map<number, number>();
  const tokens = [];
  let complete = slots.length > 0;
  for (const { value } of slots) {
    if (value === undefined) complete = false;
    // Empty strings pad shorter documents to the batch width.
    if (typeof value !== 'string' || !value.length) continue;
    const index = indices.get(value);
    if (index !== undefined) counts.set(index, (counts.get(index) ?? 0) + 1);
    tokens.push({ value, index });
  }
  return { terms, tokens, binary, complete, counts };
}

export function idfWeights(model: OMLEModel, node: Node, slots: SourceSlot[]) {
  const weights = attributeValues(model, node, 'idf');
  // The sklearn converter may insert an elementwise log transform before IDF.
  const seen = new Set<Node>();
  let source: Node | undefined = node;
  let terms: string[] = [];
  while (source?.inputs?.length === 1 && !seen.has(source)) {
    seen.add(source);
    const ref: NameRef | undefined = source.inputs[0].name;
    if (!ref || ref.field) break;
    source = model.nodes?.find(n => n.outputs?.some(o => o.name === ref.value));
    if (!source) break;
    const kind = viewerKind(source);
    if (kind === 'CountVectorizer') terms = vocabulary(model, source);
    if (kind !== 'Derive' && kind !== 'Cast') break;
  }
  const labels = node.outputs?.[0]?.field_names;
  const term = (i: number) => (terms.length === weights.length && terms[i]) ||
    labels?.[i] || slots[i]?.name || 'Feature ' + i;
  return { weights, term };
}
