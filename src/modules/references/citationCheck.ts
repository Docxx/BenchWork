/**
 * Citation check: Morgan reads a page and lists sentences that make a claim
 * with no citation, each with works from the reference library that might
 * support it. The person ticks which to cite, and `[@key]` goes after each
 * ticked sentence. Keys not in the library are dropped, never written.
 */
import type { AssistantActionSpec, AssistantSuggestion, ModuleContext } from '@core/api';
import type { LibraryState } from './state';

export interface Uncited {
  /** The sentence, as written in the page. */
  sentence: string;
  /** Why it needs a source, in a few words. */
  why: string;
  /** Library keys that might support it; empty when none fits. */
  keys: string[];
}

/** What the assistant answers with. */
export const CITATION_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      description: 'Sentences that need a citation, in page order, at most 25.',
      items: {
        type: 'object',
        properties: {
          sentence: {
            type: 'string',
            description: 'The sentence copied exactly as it is written in the page.',
          },
          why: { type: 'string', description: 'Why it needs a source, in a few words.' },
          keys: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Citation keys from the reference library that support it, best first, at most three; empty if none fits.',
          },
        },
        required: ['sentence', 'why', 'keys'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
};

export function parseUncited(value: unknown): Uncited[] {
  const raw =
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)['items']
      : null;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r: unknown) => {
    if (typeof r !== 'object' || r === null) return [];
    const row = r as Record<string, unknown>;
    const sentence = typeof row['sentence'] === 'string' ? row['sentence'].trim() : '';
    const why = typeof row['why'] === 'string' ? row['why'].trim() : '';
    const keys = Array.isArray(row['keys'])
      ? row['keys']
          .filter((k): k is string => typeof k === 'string')
          .map((k) => k.trim().replace(/^@/, ''))
          .filter((k) => k !== '')
      : [];
    return sentence === '' ? [] : [{ sentence, why, keys: [...new Set(keys)].slice(0, 3) }];
  });
}

/**
 * The page with `[@a; @b]` after `sentence`, before its closing full stop
 * (Pandoc's usual place), or null when the sentence is not in the page or
 * is already cited.
 */
export function addCitation(
  text: string,
  sentence: string,
  keys: readonly string[],
): string | null {
  if (keys.length === 0) return null;
  const at = text.indexOf(sentence);
  if (at === -1) return null;
  const after = text.slice(at + sentence.length);
  if (/^\s*\[@/.test(after) || /\[@[^\]]*\]/.test(sentence)) return null;
  const cite = `[${keys.map((k) => `@${k}`).join('; ')}]`;
  const end = /([.!?])(["'”’)]*)$/.exec(sentence);
  const cited = end
    ? `${sentence.slice(0, end.index)} ${cite}${end[1] ?? ''}${end[2] ?? ''}`
    : `${sentence} ${cite}`;
  return text.slice(0, at) + cited + after;
}

const short = (sentence: string) =>
  sentence.length > 90 ? `${sentence.slice(0, 87).trimEnd()}…` : sentence;

const titleOf = (path: string) => (path.split('/').pop() ?? path).replace(/\.md$/i, '');

/** What the person is offered: sentences with sources to tick, and those with none. */
export function citationSuggestion(
  ctx: ModuleContext,
  path: string,
  found: readonly Uncited[],
): AssistantSuggestion {
  const citable = found.filter((u) => u.keys.length > 0);
  const unsupported = found.filter((u) => u.keys.length === 0);
  if (found.length === 0) {
    return { preview: 'Every claim on this page has a citation, or needs none.', choices: [] };
  }
  return {
    preview: found
      .map(
        (u) =>
          `- "${short(u.sentence)}": ${u.why}${u.keys.length > 0 ? ` (${u.keys.map((k) => `@${k}`).join(', ')})` : ''}`,
      )
      .join('\n'),
    check: unsupported.map((u) => `Nothing in your library fits "${short(u.sentence)}"`),
    ...(citable.length > 0
      ? {
          pick: {
            label: 'Add these citations',
            items: citable.map(
              (u) => `"${short(u.sentence)}" ${u.keys.map((k) => `@${k}`).join('; ')}`,
            ),
          },
        }
      : {}),
    choices:
      citable.length === 0
        ? []
        : [
            {
              label: 'Add citations',
              async run(chosen) {
                let missed = 0;
                await ctx.app.changePage(path, (text) => {
                  let next = text;
                  for (const index of chosen) {
                    const item = citable[index];
                    if (!item) continue;
                    const changed = addCitation(next, item.sentence, item.keys);
                    if (changed === null) missed += 1;
                    else next = changed;
                  }
                  return next;
                });
                if (missed > 0) {
                  ctx.app.notify(
                    `${String(missed)} sentence${missed === 1 ? ' was' : 's were'} not found as written, so ${missed === 1 ? 'it was' : 'they were'} left as ${missed === 1 ? 'it is' : 'they are'}.`,
                  );
                }
                return path;
              },
            },
          ],
  };
}

/** "Check citations" on a page. */
export function citationCheckAction(
  ctx: ModuleContext,
  library: LibraryState,
): AssistantActionSpec {
  return {
    id: 'references.checkCitations',
    label: 'Check citations',
    where: 'page',
    shows: (target) => target.path.toLowerCase().endsWith('.md'),
    ask(target) {
      const path = target.path;
      return {
        brief: `Check the citations in "${titleOf(path)}".`,
        question: `Check the citations in my page "${titleOf(path)}".`,
        guidance: [
          'Find the sentences in the page sent with this question that make a claim needing a source but have no citation in [@key] form: findings from the literature, facts about genes or pathways, numbers, and methods taken from papers.',
          'Leave out my own results and plans, common knowledge, headings, and sentences already cited.',
          'For each, copy the sentence exactly as written, say in a few words why it needs a source, and give up to three citation keys from my reference library that support it, found and checked with the reference tools. If nothing in the library fits, give no keys. Never make up a key.',
        ].join('\n'),
        attach: [{ kind: 'page', title: titleOf(path), path }],
        answer: {
          describe: 'the sentences needing citations',
          schema: CITATION_SCHEMA,
          async use(value) {
            await library.ready;
            // Only keys really in the library are ever written.
            const found = parseUncited(value).map((u) => ({
              ...u,
              keys: u.keys.filter((k) => library.refs.has(k)),
            }));
            return citationSuggestion(ctx, path, found);
          },
        },
      };
    },
  };
}
