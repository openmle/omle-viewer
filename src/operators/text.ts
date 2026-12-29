import { display } from '../calculation.ts';
import { tokenCounts } from '../textTransforms.ts';
import { parameters, partial, unavailable, type Context, type Report } from './report.ts';

export function tokenSequence(ctx: Context): Report {
  const { node, step, slots, row } = ctx;
  const { list, text, flag, number, output, input } = parameters(ctx);
  const stop = node.op === 'StopWordsRemover', grams = node.op === 'NGram';
  const regex = node.op === 'RegexTokenizer';
  const min = number('n_min', 1), max = number('n_max', min);
  const lower = flag('lowercase', true), sensitive = flag('case_sensitive');
  const words = list('stop_words').map(String);
  const key = (s: string) => sensitive ? s : s.toLowerCase();
  const blocked = new Set(words.map(key));
  const tokens = slots.map(s => s.value).filter((v): v is string => typeof v === 'string' && v !== '');
  const kept = tokens.filter(v => !blocked.has(key(v)));
  const tensor = step?.outputs[node.outputs?.[0]?.name ?? ''];
  const width = tensor?.shape[1] ?? 1;
  const size = Math.max(0, Math.min(width, (tensor?.data?.length ?? 0) - row * width));
  const pattern = regex ? text('pattern', '\\s+') : 'Whitespace';
  const rule = stop ? 'Remove tokens in the stop list' : grams ? 'Consecutive tokens · n = ' + min + '…' + max :
    (flag('gaps', true) ? 'Split on ' : 'Extract matches for ') + pattern;
  const settings = stop ? words.length + ' words · ' + (sensitive ? 'Case sensitive' : 'Ignore case') :
    grams ? 'Shorter groups first' : (lower ? 'Lowercase' : 'Preserve case') + ' · Minimum length ' + number('min_token_length', 1);
  function window(i: number) {
    if (slots.some(s => s.value === undefined)) return;
    for (let n = Math.max(1, min); n <= Math.min(max, tokens.length); n++) {
      const count = tokens.length - n + 1;
      if (i < count) return { n, start: i, items: tokens.slice(i, i + n) };
      i -= count;
    }
  }
  return {
    rule, settings,
    panel: () => {
      if (stop) {
        let position = 0;
        return step ? {
          detail: kept.length + ' kept · ' + (tokens.length - kept.length) + ' removed from captured tokens',
          headings: ['#', 'Token', 'Action', 'Output slot', 'Recorded'],
          items: tokens.map((v, i) => {
            const removed = blocked.has(key(v)), slot = removed ? undefined : position++;
            return { cells: [i, v, removed ? 'Remove' : 'Keep', slot, slot === undefined ? undefined : output(slot)], active: removed };
          })
        } : { headings: ['#', 'Stop word', 'Comparison key'], items: words.map((v, i) => ({ cells: [i, v, key(v)] })) };
      }
      if (!step) return {
        headings: ['Parameter', 'Setting'], items: (grams ?
          [['Minimum n', min], ['Maximum n', max], ['Join with', 'Space']] :
          [['Pattern', pattern], ['Action', flag('gaps', true) ? 'Split' : 'Match'], ['Case', lower ? 'Lowercase' : 'Preserve'],
          ['Minimum token length', number('min_token_length', 1)]]).map(cells => ({ cells })),
        detail: 'Run Debug to inspect the token sequence.'
      };
      return {
        detail: 'Input · ' + (grams ? tokens.join(' · ') : display(input(0))),
        headings: grams ? ['Slot', 'n', 'Source tokens', 'N-gram'] : ['Slot', 'Token', 'Length'],
        items: Array.from({ length: size }, (_, i) => {
          const token = output(i);
          const part = grams ? window(i) : undefined;
          return { cells: grams ? [i, part?.n, part?.items.join(' + '), token] : [i, token, [...String(token)].length] };
        }).filter(r => r.cells[1] !== '' && (!grams || r.cells[3] !== '')), empty: 'No output tokens captured.'
      };
    },
    explain: i => {
      if (output(i) === '') return { formula: 'Batch padding' };
      if (stop) return kept[i] === undefined ? partial : { formula: display(kept[i]) + ' outside stop list' };
      if (grams) {
        const part = window(i);
        return part ? { feature: part.n + '-gram', formula: part.items.map(display).join(' + ') } : partial;
      }
      return { feature: 'Token ' + i, formula: rule + ' · ' + settings };
    },
  };
}

export function embeddings(ctx: Context): Report {
  const { model, node, slots, step } = ctx;
  const { matrix, output } = parameters(ctx);
  const { terms, tokens, counts, complete } = tokenCounts(model, node, slots);
  const vectors = matrix('embeddings');
  if (!vectors || vectors.rows !== terms.length) return unavailable('Embedding matrix and vocabulary must align.');
  const known = tokens.filter(t => t.index !== undefined).length;
  const weight = (i: number, d: number) => vectors.data[i * vectors.cols + d];
  return {
    rule: 'Mean of recognized word vectors',
    settings: terms.length + ' terms · ' + vectors.cols + ' dimensions',
    selector: { label: 'Dimension', choices: Array.from({ length: vectors.cols }, (_, i) => String(i)) },
    panel: d => ({
      detail: step ? known + ' recognized · ' + (tokens.length - known) + ' ignored · Output ' + display(output(d)) : undefined,
      headings: ['#', 'Word', 'Embedding', ...(step ? ['Seen', 'Contribution'] : [])],
      metric: 'Embedding',
      items: terms.map((term, i) => {
        const n = counts.get(i) ?? 0;
        return {
          cells: [i, term, weight(i, d), ...(step ? [n, complete ? weight(i, d) * n / (known || 1) : undefined] : [])],
          bar: weight(i, d), active: n > 0
        };
      }),
    }),
    explain: d => !complete ? partial : {
      feature: 'Dimension ' + d,
      formula: known ? 'Sum of word values / ' + known : 'No recognized words → 0',
      terms: [...counts].map(([i, n]) => terms[i] + ' · ' + n + ' × ' + display(weight(i, d)))
    },
  };
}
