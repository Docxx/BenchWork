// @vitest-environment node
import type { ModuleContext } from '@core/api';
import {
  claimsAction,
  compareAction,
  paperActions,
  parseClaims,
  referenceTools,
} from './assistant';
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
  collections: ['C1'],
};

function setup(note: string | null) {
  const library = {
    ready: Promise.resolve(),
    refs: new Map([[REF.key, REF]]),
    current: () => ({
      path: 'references/library.json',
      collections: [{ key: 'C1', name: 'Immunity', parent: null }],
    }),
  } as unknown as LibraryState;
  const ctx = {
    app: { resolveLink: () => Promise.resolve(note) },
    assistant: { readable: () => true },
  } as unknown as ModuleContext;
  return new Map(referenceTools(ctx, library).map((t) => [t.id, t]));
}

describe("the reference library's tools for the assistant", () => {
  it('find works by any detail, giving keys to cite and linking their notes', async () => {
    const out = await setup('references/smith2019toll.md')
      .get('references.find')
      ?.run({ query: 'toll 2019' });
    expect(out?.text).toBe(
      '@smith2019toll: Smith, A. (2019). Toll signalling in the fat body. Fly Journal. doi:10.1/toll',
    );
    expect(out?.sources).toEqual([{ path: 'references/smith2019toll.md', title: 'Smith 2019' }]);
    const none = await setup(null).get('references.find')?.run({ query: 'wolbachia' });
    expect(none?.text).toContain('No reference');
  });

  it('give one work in full, linking the library when it has no note', async () => {
    const out = await setup(null).get('references.details')?.run({ key: '@smith2019toll' });
    expect(out?.text).toContain('Abstract: Drs-GFP reports Toll activity.');
    expect(out?.text).toContain('Collections: Immunity');
    expect(out?.text).toContain('https://doi.org/10.1/toll');
    expect(out?.sources).toEqual([{ path: 'references/library.json', title: 'Smith 2019' }]);
  });
});

it('summarises a PDF, or asks what my notes say about it, sending the paper', async () => {
  const [summarise, notes] = paperActions();
  expect(summarise?.shows?.({ path: 'Papers/Toll.pdf' })).toBe(true);
  expect(summarise?.shows?.({ path: 'Papers/Toll.md' })).toBe(false);
  const request = await summarise?.ask({ path: 'Papers/Toll.pdf' });
  expect(request?.brief).toBe('Summarise "Toll".');
  expect(request?.attach).toEqual([{ kind: 'pdf', title: 'Toll', path: 'Papers/Toll.pdf' }]);
  expect((await notes?.ask({ path: 'Papers/Toll.pdf' }))?.question).toContain('Cite my notes');
});

describe('claims and comparing papers', () => {
  function shelf(files: Record<string, string> = {}, chosen: string | null = null) {
    const created: { folder: string; title: string; type: string | undefined; content: unknown }[] =
      [];
    const views: string[] = [];
    const storage: Record<string, unknown> = {
      'pdf-citations.json': { 'Papers/Toll.pdf': 'smith2019toll' },
      'paper-references.json': { 'Papers/Toll.pdf': 'Smith (2019)' },
    };
    const ctx = {
      assistant: { readable: () => true },
      storage: { read: (name: string) => Promise.resolve(storage[name] ?? null) },
      vault: {
        hashFile: () => Promise.resolve('abc123'),
        ensureDir: () => Promise.resolve(),
        freeName: (_f: string, base: string, ext: string) => Promise.resolve(`${base}${ext}`),
        exists: (path: string) =>
          Promise.resolve(Object.keys(files).some((p) => p === path || p.startsWith(`${path}/`))),
        listDir: (folder: string) =>
          Promise.resolve(
            Object.keys(files)
              .filter((p) => p.startsWith(`${folder}/`))
              .map((p) => ({
                name: p.slice(folder.length + 1),
                path: p,
                isDir: false,
                size: 1,
                modified: null,
              })),
          ),
      },
      app: {
        createPage: (folder: string, title: string, type?: string, content?: unknown) => {
          created.push({ folder, title, type, content });
          return Promise.resolve(`${folder}/${title}.md`);
        },
        openView: (id: string) => {
          views.push(id);
          return Promise.resolve();
        },
        choose: () => Promise.resolve(chosen),
      },
    } as unknown as ModuleContext;
    return { ctx, created, views };
  }

  it('reads claims and methods, keeping only those with a quote', () => {
    expect(
      parseClaims({
        items: [
          {
            kind: 'claim',
            text: 'Drs-GFP rises.',
            quote: 'Drs-GFP rose 5-fold.',
            page: 3,
            subjects: ['Toll'],
          },
          { kind: 'method', text: 'qPCR', quote: '', page: 4, subjects: [] },
          {
            kind: 'odd',
            text: 'Imd is not needed.',
            quote: 'Imd mutants were normal.',
            page: 0,
            subjects: [1],
          },
        ],
      }),
    ).toEqual([
      {
        kind: 'claim',
        text: 'Drs-GFP rises.',
        quote: 'Drs-GFP rose 5-fold.',
        page: 3,
        subjects: ['Toll'],
      },
      {
        kind: 'claim',
        text: 'Imd is not needed.',
        quote: 'Imd mutants were normal.',
        page: 1,
        subjects: [],
      },
    ]);
  });

  it('files the ticked ones as evidence notes linked to their page, then opens the shelf', async () => {
    const { ctx, created, views } = shelf();
    const request = await claimsAction(ctx).ask({ path: 'Papers/Toll.pdf' });
    const offered = await request?.answer?.use({
      items: [
        {
          kind: 'claim',
          text: 'Drs-GFP rises.',
          quote: 'Drs-GFP rose 5-fold.',
          page: 3,
          subjects: ['Toll'],
        },
        {
          kind: 'method',
          text: 'Flies were infected by pricking.',
          quote: 'We pricked flies.',
          page: 2,
          subjects: [],
        },
      ],
    });
    expect(offered?.pick?.items).toEqual([
      'Claim, p. 3: Drs-GFP rises.',
      'Method, p. 2: Flies were infected by pricking.',
    ]);
    await offered?.choices[0]?.run([0]);
    expect(created).toHaveLength(1);
    const note = created[0];
    expect(note).toMatchObject({
      folder: 'Research/Evidence',
      title: 'Drs-GFP rises',
      type: 'evidence',
    });
    const content = note?.content as { properties: Record<string, unknown>; body: string };
    expect(content.properties).toMatchObject({
      source: '[[Papers/Toll.pdf#page=3]]',
      citekey: 'smith2019toll',
      excerpt: 'Drs-GFP rose 5-fold.',
      subjects: ['Toll'],
      tags: ['morgan'],
    });
    expect(content.properties['highlightId']).toBeUndefined();
    expect(content.body).toContain('## Main finding\n\nDrs-GFP rises.');
    expect(content.body).toContain('> Drs-GFP rose 5-fold.');
    expect(views).toEqual(['references.reading']);
  });

  it('compares with another paper chosen from the library, sending both', async () => {
    const files = { 'Papers/Toll.pdf': '', 'Papers/Imd.pdf': '' };
    const request = await compareAction(shelf(files, 'Papers/Imd.pdf').ctx).ask({
      path: 'Papers/Toll.pdf',
    });
    expect(request?.brief).toBe('Compare "Toll" with "Imd".');
    expect(request?.attach?.map((a) => a.path)).toEqual(['Papers/Toll.pdf', 'Papers/Imd.pdf']);
    expect(await compareAction(shelf(files, null).ctx).ask({ path: 'Papers/Toll.pdf' })).toBeNull();
    await expect(
      Promise.resolve(
        compareAction(shelf({ 'Papers/Toll.pdf': '' }).ctx).ask({ path: 'Papers/Toll.pdf' }),
      ),
    ).rejects.toThrow('no other PDF');
  });
});
