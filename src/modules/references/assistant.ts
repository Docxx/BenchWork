/**
 * What Morgan can look up in the reference library: find works, and one
 * work's details. Only reads. A work's literature note, where there is one,
 * is its source, so answers link to it.
 */
import type { AssistantSource, AssistantToolSpec, ModuleContext } from '@core/api';
import { fullReference, searchLibrary, shortLabel, type Reference } from './library';
import type { LibraryState } from './state';

const stringInput = (input: Record<string, unknown>, key: string) => {
  const value = input[key];
  return typeof value === 'string' ? value.trim().replace(/^@/, '') : '';
};

/** The work's literature note, or the library file, as a source to link to. */
async function sourceOf(
  ctx: ModuleContext,
  library: LibraryState,
  ref: Reference,
): Promise<AssistantSource> {
  const note = await ctx.app.resolveLink(ref.key, null).catch(() => null);
  return { path: note ?? library.current().path, title: shortLabel(ref) };
}

export function referenceTools(ctx: ModuleContext, library: LibraryState): AssistantToolSpec[] {
  return [
    {
      id: 'references.find',
      title: 'Find references',
      description:
        "Searches the person's reference library (from Zotero) by words in the key, authors, year, title, journal, DOI or abstract. Gives each work's citation key, written [@key] when citing it in a draft, and its full reference.",
      input: {
        query: { type: 'string', description: 'Words to match, such as "Toll fat body 2019".' },
        limit: { type: 'number', description: 'Most works to give, 1 to 25. Default 10.' },
      },
      required: ['query'],
      async run(input) {
        await library.ready;
        const query = stringInput(input, 'query');
        const raw = input['limit'];
        const limit = Math.max(1, Math.min(typeof raw === 'number' ? Math.floor(raw) : 10, 25));
        const refs = library.refs;
        const found = searchLibrary(refs, query, limit)
          .map((c) => refs.get(c.key))
          .filter((r): r is Reference => r !== undefined);
        if (found.length === 0) return { text: `No reference in the library matches "${query}".` };
        const sources = await Promise.all(found.map((r) => sourceOf(ctx, library, r)));
        return {
          text: found.map((r) => `@${r.key}: ${fullReference(r)}`).join('\n'),
          sources,
        };
      },
    },
    {
      id: 'references.details',
      title: 'Reference details',
      description:
        'Gives one work from the reference library in full, by its citation key: the full reference, abstract, tags and link.',
      input: { key: { type: 'string', description: 'The citation key, such as "smith2019toll".' } },
      required: ['key'],
      async run(input) {
        await library.ready;
        const key = stringInput(input, 'key');
        const ref = library.refs.get(key);
        if (!ref) return { text: `No reference has the key ${key}.` };
        const collections = library
          .current()
          .collections.filter((c) => ref.collections?.includes(c.key))
          .map((c) => c.name);
        const lines = [
          `@${ref.key}: ${fullReference(ref)}`,
          ref.abstract && `Abstract: ${ref.abstract}`,
          ref.subjects?.length ? `Tags: ${ref.subjects.join(', ')}` : '',
          collections.length > 0 ? `Collections: ${collections.join(', ')}` : '',
          ref.doi ? `https://doi.org/${ref.doi}` : ref.url,
        ];
        return {
          text: lines.filter(Boolean).join('\n'),
          sources: [await sourceOf(ctx, library, ref)],
        };
      },
    },
  ];
}
