/**
 * What Morgan can look up in the reference library: find works, and one
 * work's details. Only reads. A work's literature note, where there is one,
 * is its source, so answers link to it.
 */
import type {
  AssistantActionSpec,
  AssistantSource,
  AssistantToolSpec,
  ModuleContext,
} from '@core/api';
import { evidenceContent, EVIDENCE, READING } from './evidence';
import { paperPaths, parsePdfLibrary } from './filePaper';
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
  // A literature note in a private folder is not linked; the details come from the library.
  const linked = note !== null && ctx.assistant.readable(note) ? note : null;
  return { path: linked ?? library.current().path, title: shortLabel(ref) };
}

/** Why the library cannot be used, when it is in a private folder; null when it can. */
function privateLibrary(ctx: ModuleContext, library: LibraryState): string | null {
  return ctx.assistant.readable(library.current().path)
    ? null
    : 'The reference library is in a private folder, so it cannot be searched.';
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
        const hidden = privateLibrary(ctx, library);
        if (hidden !== null) return { text: hidden };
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
        const hidden = privateLibrary(ctx, library);
        if (hidden !== null) return { text: hidden };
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

const paperName = (path: string) => (path.split('/').pop() ?? path).replace(/\.pdf$/i, '');

/** "Summarise this paper" and "What do my notes say about this?" on a PDF. */
export function paperActions(): AssistantActionSpec[] {
  const isPdf = (path: string) => path.toLowerCase().endsWith('.pdf');
  return [
    {
      id: 'references.summarise',
      label: 'Summarise this paper',
      where: 'pdf',
      shows: (target) => isPdf(target.path),
      ask: (target) => ({
        brief: `Summarise "${paperName(target.path)}".`,
        question:
          'Summarise this paper for me: what it asked, how (methods, organisms and key strains or reagents), what it found, and its limits. Give the page for each finding as "p. N". Keep it to a short paragraph and a few "- " points. If it is in my reference library, give its citation key.',
        attach: [{ kind: 'pdf', title: paperName(target.path), path: target.path }],
      }),
    },
    {
      id: 'references.myNotes',
      label: 'What do my notes say about this?',
      where: 'pdf',
      shows: (target) => isPdf(target.path),
      ask: (target) => ({
        brief: `What do my notes say about "${paperName(target.path)}"?`,
        question:
          'What do my notes say about this paper and its topic? Search my vault for its authors, its key terms, genes and strains, and its citation key, and read what you find. Say where my notes agree with it, where they differ or disagree, and what I have not written about yet. Cite my notes, not the paper, except to say what it claims.',
        attach: [{ kind: 'pdf', title: paperName(target.path), path: target.path }],
      }),
    },
  ];
}

export interface PaperItem {
  kind: 'claim' | 'method';
  /** The claim or method in plain words. */
  text: string;
  /** The paper's own words, quoted exactly. */
  quote: string;
  page: number;
  subjects: string[];
}

/** What the assistant answers with for claims and methods. */
export const CLAIMS_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      description:
        'The main claims and the key methods, at most twelve, in the order of the paper.',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['claim', 'method'] },
          text: { type: 'string', description: 'The claim or method in one plain sentence.' },
          quote: {
            type: 'string',
            description:
              'The sentence from the paper it rests on, copied exactly, at most 300 characters.',
          },
          page: { type: 'integer', description: 'The PDF page the quote is on, from 1.' },
          subjects: {
            type: 'array',
            items: { type: 'string' },
            description: 'One to three short subjects, such as "Toll pathway".',
          },
        },
        required: ['kind', 'text', 'quote', 'page', 'subjects'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
};

export function parseClaims(value: unknown): PaperItem[] {
  const raw =
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)['items']
      : null;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r: unknown) => {
    if (typeof r !== 'object' || r === null) return [];
    const row = r as Record<string, unknown>;
    const str = (k: string) => (typeof row[k] === 'string' ? row[k].trim() : '');
    const text = str('text');
    const quote = str('quote');
    if (text === '' || quote === '') return [];
    const page = typeof row['page'] === 'number' && row['page'] >= 1 ? Math.floor(row['page']) : 1;
    const subjects = Array.isArray(row['subjects'])
      ? row['subjects'].filter((s): s is string => typeof s === 'string' && s.trim() !== '')
      : [];
    return [{ kind: row['kind'] === 'method' ? 'method' : 'claim', text, quote, page, subjects }];
  });
}

/** One item as an evidence note on the shelf, linked to its page in the PDF. */
export async function fileEvidence(
  ctx: ModuleContext,
  pdf: string,
  item: PaperItem,
  citekey: string,
  reference: string,
): Promise<string | null> {
  const content = evidenceContent(
    { mode: 'structured', path: pdf, page: item.page, highlightId: '', text: item.quote },
    `${item.kind === 'claim' ? 'Claim' : 'Method'} found by Morgan; check the quote against the page.`,
    citekey,
    [],
    await ctx.vault.hashFile(pdf),
    item.subjects,
    reference,
  );
  const body = (content.body ?? '').replace(
    item.kind === 'claim' ? '## Main finding\n\n' : '## Methods and limitations\n\n',
    (heading) => `${heading}${item.text}\n\n`,
  );
  const folder = 'Research/Evidence';
  await ctx.vault.ensureDir(folder);
  const base =
    item.text
      .replace(/[<>:"/\\|?*#^[\]]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 90)
      .replace(/[. ]+$/, '') || 'Evidence';
  const name = (await ctx.vault.freeName(folder, base, '.md')).slice(0, -3);
  return ctx.app.createPage(
    folder,
    name,
    EVIDENCE,
    { ...content, properties: { ...content.properties, tags: ['morgan'] }, body },
    { background: true },
  );
}

/** "Find claims and methods" on a PDF: a list to tick, then filed on the Evidence Shelf. */
export function claimsAction(ctx: ModuleContext): AssistantActionSpec {
  return {
    id: 'references.claims',
    label: 'Find claims and methods',
    where: 'pdf',
    shows: (target) => target.path.toLowerCase().endsWith('.pdf'),
    async ask(target) {
      const pdf = target.path;
      const citations =
        (await ctx.storage.read<Record<string, string>>('pdf-citations.json')) ?? {};
      const references =
        (await ctx.storage.read<Record<string, string>>('paper-references.json')) ?? {};
      const citekey = citations[pdf] ?? '';
      const reference = references[pdf] ?? '';
      return {
        brief: `Find the claims and methods in "${paperName(pdf)}".`,
        question:
          'Find the main claims this paper makes and the key methods it uses, at most twelve in all, in the order of the paper. For each, give it in one plain sentence, quote the sentence it rests on exactly as printed, and give the page. Leave out background the paper only cites from others.',
        attach: [{ kind: 'pdf', title: paperName(pdf), path: pdf }],
        answer: {
          describe: 'the claims and methods',
          schema: CLAIMS_SCHEMA,
          use(value) {
            const items = parseClaims(value);
            if (items.length === 0) throw new Error('No claims or methods came back.');
            return {
              preview: items
                .map(
                  (i) =>
                    `- **${i.kind === 'claim' ? 'Claim' : 'Method'}** (p. ${String(i.page)}): ${i.text}`,
                )
                .join('\n'),
              pick: {
                label: 'Send these to the Evidence Shelf',
                items: items.map(
                  (i) =>
                    `${i.kind === 'claim' ? 'Claim' : 'Method'}, p. ${String(i.page)}: ${i.text}`,
                ),
              },
              choices: [
                {
                  label: 'Send to the Evidence Shelf',
                  async run(chosen) {
                    for (const index of chosen) {
                      const item = items[index];
                      if (item) await fileEvidence(ctx, pdf, item, citekey, reference);
                    }
                    await ctx.app.openView(READING);
                    return null;
                  },
                },
              ],
            };
          },
        },
      };
    },
  };
}

/** PDFs in the reading library, as the PDF library finds them. */
async function libraryPdfs(ctx: ModuleContext): Promise<string[]> {
  const settings = parsePdfLibrary(await ctx.storage.read('reading-library.json'));
  const folder = settings.folder ?? 'Papers';
  if (folder !== '' && !(await ctx.vault.exists(folder))) return [];
  return paperPaths(ctx, folder, settings.recursive);
}

/** "Compare with another paper" on a PDF: choose the other, and both go to Morgan. */
export function compareAction(ctx: ModuleContext): AssistantActionSpec {
  return {
    id: 'references.compare',
    label: 'Compare with another paper',
    where: 'pdf',
    shows: (target) => target.path.toLowerCase().endsWith('.pdf'),
    async ask(target) {
      // Only papers the assistant may read are offered.
      const others = (await libraryPdfs(ctx)).filter(
        (p) => p !== target.path && ctx.assistant.readable(p),
      );
      if (others.length === 0)
        throw new Error('There is no other PDF in the reading library to compare with.');
      const other = await ctx.app.choose({
        title: `Compare ${paperName(target.path)} with`,
        label: 'Paper',
        options: others.map((p) => ({
          value: p,
          label: paperName(p),
          hint: p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : 'Vault',
        })),
      });
      if (other === null) return null;
      const one = paperName(target.path);
      const two = paperName(other);
      return {
        brief: `Compare "${one}" with "${two}".`,
        question: [
          `Compare these two papers: "${one}" and "${two}".`,
          '',
          'Give, under short headings on their own lines: what each asked; how their methods differ (organisms, strains or lines, conditions, measures); where their findings agree; where they disagree or cannot both be right, and why that might be; and what that means for my work, using my notes if they speak to it. Give pages as "p. N" with the paper named. Keep it plain and short.',
        ].join('\n'),
        attach: [
          { kind: 'pdf', title: one, path: target.path },
          { kind: 'pdf', title: two, path: other },
        ],
      };
    },
  };
}
