/**
 * "Draft a reading note" on a PDF: Morgan reads the paper and gives back a
 * sectioned draft, which the person ticks through and accepts. The draft is
 * added to the paper's literature note, under a dated heading of its own, so
 * nothing already written is touched.
 *
 * The note records which PDF it was drafted from, in its own properties, so
 * the paper and its note are not two unconnected things.
 */
import type { AssistantActionSpec, ModuleContext } from '@core/api';
import { fullReference, searchLibrary, shortLabel, type Reference } from './library';
import { NOTES_FOLDER, REFERENCE, noteContent } from './notes';
import type { LibraryState } from './state';

/** The heading a draft is added under, and the marker that says it is a draft. */
export const DRAFT_HEADING = 'Reading note draft';
/** Which parts of a draft can be ticked. */
export type PartKind = 'finding' | 'quote' | 'relevance';

export interface ReadingQuote {
  /** The paper's own words, copied exactly. */
  quote: string;
  page: number;
  /** Why it is worth quoting, in a few words. */
  why: string;
}

export interface ReadingNoteDraft {
  question: string;
  method: string;
  result: string;
  caveat: string;
  quotes: ReadingQuote[];
  /** Morgan's reading of what the paper means for the person's work. */
  relevance: string[];
  subjects: string[];
}

/** One tickable part of a draft, in the order the panel lists them. */
export interface DraftPart {
  kind: PartKind;
  /** For a finding: "Question", "Method", "Result" or "Caveat". */
  label: string;
  text: string;
  page?: number;
  /** What the panel shows beside the tick box. */
  item: string;
}

export const READING_NOTE_SCHEMA = {
  type: 'object',
  properties: {
    question: { type: 'string', description: 'What the paper asked, in one plain sentence.' },
    method: {
      type: 'string',
      description:
        'How it went about it: organisms, strains or lines, conditions and measures, in one or two sentences.',
    },
    result: { type: 'string', description: 'What it found, in one or two plain sentences.' },
    caveat: {
      type: 'string',
      description:
        'The main limit or caveat, including one the paper does not admit itself. Empty if there is none worth saying.',
    },
    quotes: {
      type: 'array',
      description: 'Lines worth quoting, at most six, in the order of the paper.',
      items: {
        type: 'object',
        properties: {
          quote: {
            type: 'string',
            description: 'The sentence as printed, copied exactly, at most 300 characters.',
          },
          page: { type: 'integer', description: 'The PDF page it is on, from 1.' },
          why: { type: 'string', description: 'Why it is worth keeping, in a few words.' },
        },
        required: ['quote', 'page', 'why'],
        additionalProperties: false,
      },
    },
    relevance: {
      type: 'array',
      description:
        "How this bears on the person's own work, at most five points, each in one or two sentences. This is your reading, not the paper's claim.",
      items: { type: 'string' },
    },
    subjects: {
      type: 'array',
      description: 'One to four short subjects, such as "Toll pathway" or "GeneSwitch".',
      items: { type: 'string' },
    },
  },
  required: ['question', 'method', 'result', 'caveat', 'quotes', 'relevance', 'subjects'],
  additionalProperties: false,
};

const str = (row: Record<string, unknown>, key: string) =>
  typeof row[key] === 'string' ? row[key].trim() : '';

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value
        .filter((s): s is string => typeof s === 'string' && s.trim() !== '')
        .map((s) => s.trim())
    : [];

/** Reads a draft from the model's answer; null when nothing usable came back. */
export function parseReadingNote(value: unknown): ReadingNoteDraft | null {
  if (typeof value !== 'object' || value === null) return null;
  const row = value as Record<string, unknown>;
  const quotes = (Array.isArray(row['quotes']) ? row['quotes'] : []).flatMap((q: unknown) => {
    if (typeof q !== 'object' || q === null) return [];
    const item = q as Record<string, unknown>;
    const quote = str(item, 'quote');
    if (quote === '') return [];
    const page =
      typeof item['page'] === 'number' && item['page'] >= 1 ? Math.floor(item['page']) : 1;
    return [{ quote, page, why: str(item, 'why') }];
  });
  const draft: ReadingNoteDraft = {
    question: str(row, 'question'),
    method: str(row, 'method'),
    result: str(row, 'result'),
    caveat: str(row, 'caveat'),
    quotes,
    relevance: strings(row['relevance']),
    subjects: strings(row['subjects']),
  };
  const empty =
    draft.question === '' &&
    draft.method === '' &&
    draft.result === '' &&
    draft.quotes.length === 0 &&
    draft.relevance.length === 0;
  return empty ? null : draft;
}

/** Every part of a draft the person can tick, in the order they are shown. */
export function draftParts(draft: ReadingNoteDraft): DraftPart[] {
  const findings: DraftPart[] = (
    [
      ['Question', draft.question],
      ['Method', draft.method],
      ['Result', draft.result],
      ['Caveat', draft.caveat],
    ] as const
  )
    .filter(([, text]) => text !== '')
    .map(([label, text]) => ({ kind: 'finding', label, text, item: `${label}: ${text}` }));
  const quotes: DraftPart[] = draft.quotes.map((q) => ({
    kind: 'quote',
    label: 'Quote',
    text: q.quote,
    page: q.page,
    item: `Quote, p. ${String(q.page)}: ${q.quote}`,
  }));
  const relevance: DraftPart[] = draft.relevance.map((text) => ({
    kind: 'relevance',
    label: 'Relevance',
    text,
    item: `Relevance (my reading): ${text}`,
  }));
  return [...findings, ...quotes, ...relevance];
}

/** Today as YYYY-MM-DD, by this device's clock. */
function today(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * The draft as Markdown, with only the ticked parts. `pdf` is linked from
 * each quote so the page it came from is one tap away.
 */
export function draftMarkdown(
  draft: ReadingNoteDraft,
  chosen: readonly number[],
  pdf: string,
  now: Date = new Date(),
): string {
  const parts = draftParts(draft);
  const kept = (kind: PartKind) =>
    parts.filter((p, index) => p.kind === kind && chosen.includes(index));
  const findings = kept('finding');
  const quotes = kept('quote');
  const relevance = kept('relevance');
  const lines: string[] = [
    `## ${DRAFT_HEADING}, ${today(now)}`,
    '',
    `Drafted by Morgan from [[${pdf}]]. Check it against the paper, then edit it as your own.`,
    '',
  ];
  if (findings.length > 0) {
    lines.push('### Findings and methods', '');
    for (const part of findings) lines.push(`**${part.label}.** ${part.text}`, '');
  }
  if (quotes.length > 0) {
    lines.push('### Worth quoting', '');
    for (const part of quotes) {
      const page = String(part.page ?? 1);
      lines.push(`> ${part.text}`, '', `[[${pdf}#page=${page}|p. ${page}]]`, '');
    }
  }
  if (relevance.length > 0) {
    lines.push(
      '### Relevance to my work',
      '',
      "Morgan's reading of the paper against your notes, not anything the paper claims.",
      '',
    );
    for (const part of relevance) lines.push(`- ${part.text}`, '');
  }
  return lines.join('\n');
}

/** What the panel shows before anything is written. */
export function draftPreview(draft: ReadingNoteDraft, pdf: string, now?: Date): string {
  return draftMarkdown(
    draft,
    draftParts(draft).map((_, index) => index),
    pdf,
    now,
  );
}

const paperName = (path: string) => (path.split('/').pop() ?? path).replace(/\.pdf$/i, '');

/**
 * Which work in the library the PDF is: the key already recorded for it, or
 * one the person taps from the works whose details match the file name.
 * Null when they cancel; '' when they say it is not in the library.
 */
async function citekeyFor(
  ctx: ModuleContext,
  library: LibraryState,
  pdf: string,
): Promise<string | null> {
  const citations = (await ctx.storage.read<Record<string, string>>('pdf-citations.json')) ?? {};
  const recorded = citations[pdf];
  if (typeof recorded === 'string' && recorded !== '') return recorded;
  await library.ready;
  const found = searchLibrary(library.refs, paperName(pdf).replace(/[-_]+/g, ' '), 8);
  const options = found.flatMap((choice) => {
    const ref = library.refs.get(choice.key);
    return ref ? [{ value: ref.key, label: shortLabel(ref), hint: ref.title }] : [];
  });
  const picked = await ctx.app.choose({
    title: `Which reference is "${paperName(pdf)}"?`,
    label: 'Reference',
    options: [...options, { value: '', label: 'Not in my library', hint: 'Note the PDF only' }],
  });
  if (picked === null) return null;
  if (picked !== '') {
    await ctx.storage.write('pdf-citations.json', { ...citations, [pdf]: picked });
    const ref = library.refs.get(picked);
    if (ref) {
      const references =
        (await ctx.storage.read<Record<string, string>>('paper-references.json')) ?? {};
      await ctx.storage.write('paper-references.json', {
        ...references,
        [pdf]: fullReference(ref),
      });
    }
  }
  return picked;
}

/**
 * The literature note the draft goes into: an existing page of that citation
 * key, a new one in `references/`, or, for a paper that is not in the
 * library, a page named after the PDF. Never overwrites a note's text.
 */
async function noteFor(
  ctx: ModuleContext,
  library: LibraryState,
  pdf: string,
  citekey: string,
): Promise<string | null> {
  if (citekey !== '') {
    const existing = await ctx.app.resolveLink(citekey, null).catch(() => null);
    if (existing !== null) return existing;
  }
  const ref: Reference | undefined = citekey === '' ? undefined : library.refs.get(citekey);
  const title = citekey === '' ? paperName(pdf) : citekey;
  await ctx.vault.ensureDir(NOTES_FOLDER);
  const name = (await ctx.vault.freeName(NOTES_FOLDER, title, '.md')).slice(0, -3);
  return ctx.app.createPage(NOTES_FOLDER, name, REFERENCE, noteContent(ref, title), {
    background: true,
  });
}

/** Records, on the note itself, the PDF it was read from and its subjects. */
async function recordSource(
  ctx: ModuleContext,
  note: string,
  pdf: string,
  subjects: readonly string[],
): Promise<void> {
  const properties = (await ctx.app.pageProperties(note).catch(() => null)) ?? {};
  const existing = Array.isArray(properties['subjects'])
    ? properties['subjects'].filter((s): s is string => typeof s === 'string')
    : [];
  const merged = [...existing];
  for (const subject of subjects) if (!merged.includes(subject)) merged.push(subject);
  await ctx.app.setPageProperties(note, {
    pdf: `[[${pdf}]]`,
    pdfSha256: await ctx.vault.hashFile(pdf).catch(() => ''),
    ...(merged.length > 0 ? { subjects: merged } : {}),
  });
}

const QUESTION = [
  'Draft a reading note for this paper, for my own notes.',
  '',
  'Give three things:',
  '1. Findings and methods: what it asked, how it went about it (organisms, strains or lines, conditions, measures), what it found, and the main caveat.',
  '2. The lines worth quoting, copied exactly as printed, each with its PDF page and a few words on why it is worth keeping.',
  "3. How it bears on my own work. Search my vault first: my notes, lab records and line plans, so this is about my actual projects, lines and readouts, and not generic. Say plainly where it supports what I am doing, where it argues against it, and what it suggests I try or check. This part is your reading, not the paper, so do not dress it up as the paper's claim.",
  '',
  'Plain words, UK English, no em dashes. Leave a part empty rather than padding it.',
].join('\n');

/** "Draft a reading note" on a PDF in the reader. */
export function draftNoteAction(ctx: ModuleContext, library: LibraryState): AssistantActionSpec {
  return {
    id: 'references.draftNote',
    label: 'Draft a reading note',
    where: 'pdf',
    shows: (target) => target.path.toLowerCase().endsWith('.pdf'),
    async ask(target) {
      const pdf = target.path;
      const citekey = await citekeyFor(ctx, library, pdf);
      if (citekey === null) return null;
      const ref = citekey === '' ? undefined : library.refs.get(citekey);
      return {
        brief: `Draft a reading note for "${paperName(pdf)}".`,
        question: ref
          ? `${QUESTION}\n\nThe paper is ${fullReference(ref)} Cite it as [@${citekey}] if you need to.`
          : QUESTION,
        attach: [{ kind: 'pdf', title: paperName(pdf), path: pdf }],
        answer: {
          describe: 'the reading note',
          schema: READING_NOTE_SCHEMA,
          use(value) {
            const draft = parseReadingNote(value);
            if (draft === null) throw new Error('No reading note came back.');
            const parts = draftParts(draft);
            return {
              preview: draftPreview(draft, pdf),
              check: ['Every quote, against its page in the PDF.'],
              pick: { label: 'Keep these parts', items: parts.map((p) => p.item) },
              choices: [
                {
                  label: 'Add to the literature note',
                  async run(chosen) {
                    if (chosen.length === 0) throw new Error('Tick at least one part to keep.');
                    const note = await noteFor(ctx, library, pdf, citekey);
                    if (note === null) throw new Error('The literature note could not be made.');
                    await ctx.app.appendToPage(note, draftMarkdown(draft, chosen, pdf));
                    await recordSource(ctx, note, pdf, draft.subjects);
                    return note;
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
