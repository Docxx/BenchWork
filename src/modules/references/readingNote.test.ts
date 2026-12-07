// @vitest-environment node
import type { AssistantSuggestion, ModuleContext } from '@core/api';
import {
  DRAFT_HEADING,
  draftMarkdown,
  draftNoteAction,
  draftParts,
  parseReadingNote,
  type ReadingNoteDraft,
} from './readingNote';
import type { Reference } from './library';
import type { LibraryState } from './state';

const REF: Reference = {
  key: 'smith2019toll',
  title: 'Toll signalling in the fat body',
  authors: [{ family: 'Smith', given: 'Anna' }],
  year: '2019',
  container: 'Fly Journal',
  doi: '10.1/toll',
  url: '',
  abstract: 'Drs-GFP reports Toll activity.',
  subjects: ['immunity'],
};

const ANSWER = {
  question: 'Does fat body Toll drive the systemic response?',
  method: 'daGS driver with UAS-Tl.10b, RU486 fed to adults, Drs-GFP read out.',
  result: 'Induction raised Drs within six hours.',
  caveat: 'Only one driver, and no IMD control.',
  quotes: [
    { quote: 'Drs-GFP rose by six hours after feeding.', page: 4, why: 'the timing' },
    { quote: '', page: 9, why: 'dropped' },
  ],
  relevance: ['Supports feeding RU486 to adults rather than larvae.'],
  subjects: ['Toll pathway', 'GeneSwitch'],
};

const DRAFT = parseReadingNote(ANSWER) as ReadingNoteDraft;
const PDF = 'Literature/Smith 2019 Toll.pdf';
const NOW = new Date(2026, 11, 4);

describe('reading a drafted note from the model', () => {
  it('keeps the parts that came back and drops a quote without words', () => {
    expect(DRAFT.quotes).toEqual([
      { quote: 'Drs-GFP rose by six hours after feeding.', page: 4, why: 'the timing' },
    ]);
    expect(DRAFT.subjects).toEqual(['Toll pathway', 'GeneSwitch']);
  });

  it('gives nothing back for an empty or unusable answer', () => {
    expect(parseReadingNote(null)).toBeNull();
    expect(
      parseReadingNote({ question: '', method: '', result: '', quotes: [], relevance: [] }),
    ).toBeNull();
  });

  it('lists findings, then quotes, then relevance, for the person to tick', () => {
    expect(draftParts(DRAFT).map((p) => p.kind)).toEqual([
      'finding',
      'finding',
      'finding',
      'finding',
      'quote',
      'relevance',
    ]);
    expect(draftParts(DRAFT)[4]?.item).toBe(
      'Quote, p. 4: Drs-GFP rose by six hours after feeding.',
    );
  });
});

describe('the draft as Markdown', () => {
  it('sections it, links each quote to its page, and says the relevance is inferred', () => {
    const all = draftParts(DRAFT).map((_, index) => index);
    const text = draftMarkdown(DRAFT, all, PDF, NOW);
    expect(text).toContain(`## ${DRAFT_HEADING}, 2026-12-04`);
    expect(text).toContain(`Drafted by Morgan from [[${PDF}]].`);
    expect(text).toContain('### Findings and methods');
    expect(text).toContain('**Caveat.** Only one driver, and no IMD control.');
    expect(text).toContain('> Drs-GFP rose by six hours after feeding.');
    expect(text).toContain(`[[${PDF}#page=4|p. 4]]`);
    expect(text).toContain('### Relevance to my work');
    expect(text).toContain("Morgan's reading of the paper against your notes");
  });

  it('leaves out a section whose parts were all unticked', () => {
    const text = draftMarkdown(DRAFT, [0], PDF, NOW);
    expect(text).toContain('**Question.**');
    expect(text).not.toContain('### Worth quoting');
    expect(text).not.toContain('### Relevance to my work');
  });
});

type Action = ReturnType<typeof draftNoteAction>;

interface Fake {
  action: Action;
  appended: { path: string; markdown: string }[];
  created: { folder: string; title: string }[];
  properties: () => Record<string, unknown>;
  storage: Record<string, unknown>;
  chosen: string[];
}

function fake(options: { note?: string | null; citations?: Record<string, string> } = {}): Fake {
  const appended: { path: string; markdown: string }[] = [];
  const created: { folder: string; title: string }[] = [];
  let properties: Record<string, unknown> = { citekey: 'smith2019toll', subjects: ['immunity'] };
  const storage: Record<string, unknown> = options.citations
    ? { 'pdf-citations.json': options.citations }
    : {};
  const chosen: string[] = [];
  const library = {
    ready: Promise.resolve(),
    refs: new Map([[REF.key, REF]]),
  } as unknown as LibraryState;
  const ctx = {
    assistant: { readable: () => true },
    storage: {
      read: (name: string) => Promise.resolve(storage[name] ?? null),
      write: (name: string, value: unknown) => {
        storage[name] = value;
        return Promise.resolve();
      },
    },
    vault: {
      ensureDir: () => Promise.resolve(),
      freeName: (_folder: string, base: string, ext: string) => Promise.resolve(`${base}${ext}`),
      hashFile: () => Promise.resolve('abc123'),
    },
    app: {
      resolveLink: () => Promise.resolve(options.note ?? null),
      createPage: (folder: string, title: string) => {
        created.push({ folder, title });
        return Promise.resolve(`${folder}/${title}.md`);
      },
      appendToPage: (path: string, markdown: string) => {
        appended.push({ path, markdown });
        return Promise.resolve();
      },
      pageProperties: () => Promise.resolve(properties),
      setPageProperties: (_path: string, changes: Record<string, unknown>) => {
        properties = { ...properties, ...changes };
        return Promise.resolve();
      },
      choose: (o: { options: readonly { value: string }[] }) => {
        chosen.push(o.options.map((c) => c.value).join('|'));
        return Promise.resolve(REF.key);
      },
    },
  } as unknown as ModuleContext;
  return {
    action: draftNoteAction(ctx, library),
    appended,
    created,
    properties: () => properties,
    storage,
    chosen,
  };
}

async function suggest(f: Fake) {
  const request = await f.action.ask({ path: PDF });
  if (!request?.answer) throw new Error('The action asked nothing.');
  return { request, suggestion: (await request.answer.use(ANSWER)) as AssistantSuggestion };
}

describe('the "Draft a reading note" action', () => {
  it('shows only on PDFs and sends the paper with the question', async () => {
    const f = fake({ citations: { [PDF]: REF.key } });
    expect(f.action.shows?.({ path: PDF })).toBe(true);
    expect(f.action.shows?.({ path: 'Literature/Smith.md' })).toBe(false);
    const { request } = await suggest(f);
    expect(request.brief).toBe('Draft a reading note for "Smith 2019 Toll".');
    expect(request.attach).toEqual([{ kind: 'pdf', title: 'Smith 2019 Toll', path: PDF }]);
    expect(request.question).toContain('Search my vault first');
    expect(request.question).toContain('[@smith2019toll]');
  });

  it('asks which reference an unlinked PDF is, and records the answer', async () => {
    const f = fake();
    await suggest(f);
    expect(f.chosen[0]).toBe('smith2019toll|');
    expect(f.storage['pdf-citations.json']).toEqual({ [PDF]: REF.key });
    expect(f.storage['paper-references.json']).toEqual({
      [PDF]: 'Smith, A. (2019). Toll signalling in the fat body. Fly Journal. doi:10.1/toll',
    });
  });

  it('adds the ticked parts to the existing note, leaving what is there alone', async () => {
    const f = fake({ note: 'references/smith2019toll.md', citations: { [PDF]: REF.key } });
    const { suggestion } = await suggest(f);
    expect(suggestion.pick?.items.length).toBe(6);
    expect(suggestion.check?.[0]).toContain('against its page');
    const where = await suggestion.choices[0]?.run([0, 4]);
    expect(where).toBe('references/smith2019toll.md');
    expect(f.created).toEqual([]);
    expect(f.appended[0]?.path).toBe('references/smith2019toll.md');
    expect(f.appended[0]?.markdown).toContain('**Question.**');
    expect(f.appended[0]?.markdown).toContain(`[[${PDF}#page=4|p. 4]]`);
    expect(f.appended[0]?.markdown).not.toContain('### Relevance to my work');
  });

  it('records the PDF on the note and keeps its subjects', async () => {
    const f = fake({ note: 'references/smith2019toll.md', citations: { [PDF]: REF.key } });
    const { suggestion } = await suggest(f);
    await suggestion.choices[0]?.run([0]);
    expect(f.properties()['pdf']).toBe(`[[${PDF}]]`);
    expect(f.properties()['pdfSha256']).toBe('abc123');
    expect(f.properties()['subjects']).toEqual(['immunity', 'Toll pathway', 'GeneSwitch']);
  });

  it('makes the literature note when the paper has none yet', async () => {
    const f = fake({ note: null, citations: { [PDF]: REF.key } });
    const { suggestion } = await suggest(f);
    await suggestion.choices[0]?.run([0]);
    expect(f.created).toEqual([{ folder: 'references', title: 'smith2019toll' }]);
    expect(f.appended[0]?.path).toBe('references/smith2019toll.md');
  });

  it('refuses to write when nothing is ticked, and when no note came back', async () => {
    const f = fake({ citations: { [PDF]: REF.key } });
    const { request, suggestion } = await suggest(f);
    await expect(suggestion.choices[0]?.run([])).rejects.toThrow('Tick at least one');
    expect(() => request.answer?.use({})).toThrow('No reading note');
  });
});
