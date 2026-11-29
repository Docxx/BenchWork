// @vitest-environment node
import type { ModuleContext } from '@core/api';
import { paperActions, referenceTools } from './assistant';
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
  const ctx = { app: { resolveLink: () => Promise.resolve(note) } } as unknown as ModuleContext;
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
