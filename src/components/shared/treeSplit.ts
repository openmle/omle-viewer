import type { Tree } from '@openmle/omle';
import { formatNumber } from './formatNumber.ts';

const symbols: Record<string, string> = {
  LESS_THAN: '<', LESS_OR_EQUAL: '≤', GREATER_THAN: '>', GREATER_OR_EQUAL: '≥',
  EQUAL: '=', NOT_EQUAL: '≠', IN_SET: '∈', NOT_IN_SET: '∉',
};

export function splitCondition(tree: Tree | undefined, index: number, threshold?: number, fallbackOp?: string,
                               format = formatNumber) {
  const op = tree?.split_op?.[index] ?? fallbackOp ?? 'LESS_THAN';
  if (op === 'IS_MISSING') return 'is missing';
  if (op === 'IN_SET' || op === 'NOT_IN_SET') {
    const offset = tree?.category_set_offset?.[index] ?? 0;
    const count = tree?.category_set_count?.[index] ?? 0;
    const items = tree?.category_set?.slice(offset, offset + count);
    return symbols[op] + ' ' + (items ? '{' + items.join(', ') + '}' : '?');
  }
  return (symbols[op] ?? '?') + ' ' + (threshold == null ? '?' : format(threshold));
}

export function splitFeature(tree: Tree, index: number, names: string[]) {
  const feature = tree.split_feature?.[index];
  return feature === undefined ? '?' : names[feature] ?? 'f' + feature;
}
