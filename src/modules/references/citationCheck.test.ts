// @vitest-environment node
import type { ModuleContext } from '@core/api';
import { CITATION_SCHEMA, addCitation, citationCheckAction, parseUncited } from './citationCheck';
import type { Reference } from './library';
import type { LibraryState } from './state';

const PAGE =
  '# Introduction\n\nToll signalling drives Drosomycin in the fat body. We used Drs-GFP [@ours].\n\nMyD88 is an adaptor (see "Smith").\n';

describe('adding a citation to a sentence', () => {
  it('goes before the closing full stop, as Pandoc writes it', () => {
    expect(
      addCitation(PAGE, 'Toll signalling drives Drosomycin in the fat body.', ['a', 'b']),
    ).toBe(PAGE.replace('in the fat body.', 'in the fat body [@a; @b].'));
    expect(addCitation('No stop here', 'No stop here', ['a'])).toBe('No stop here [@a]');
    expect(addCitation(PAGE, 'MyD88 is an adaptor (see "Smith").', ['smith2019'])).toContain(
      'MyD88 is an adaptor (see "Smith") [@smith2019].',
    );
  });

  it('leaves sentences alone that are missing, already cited, or given no keys', () => {
    expect(addCitation(PAGE, 'Not in the page.', ['a'])).toBeNull();
    expect(addCitation(PAGE, 'We used Drs-GFP [@ours].', ['a'])).toBeNull();
    expect(addCitation(PAGE, 'Toll signalling drives Drosomycin in the fat body.', [])).toBeNull();
  });
});

describe('the citation check', () => {
  const library = {
    ready: Promise.resolve(),
    refs: new Map<string, Reference>([
      ['lemaitre2007', { key: 'lemaitre2007' } as Reference],
      ['smith2019', { key: 'smith2019' } as Reference],
    ]),
  } as unknown as LibraryState;

  function setup(page: string) {
    let text = page;
    const notes: string[] = [];
    const ctx = {
      app: {
        changePage: (_path: string, change: (t: string) => string) => {
          text = change(text);
          return Promise.resolve();
        },
        notify: (m: string) => notes.push(m),
      },
    } as unknown as ModuleContext;
    return { ctx, notes, text: () => text };
  }

  it('asks for closed answers, as strict tools need', () => {
    const closed = (schema: unknown): boolean => {
      if (typeof schema !== 'object' || schema === null) return true;
      const s = schema as Record<string, unknown>;
      if (s['type'] === 'object' && s['additionalProperties'] !== false) return false;
      return Object.values(s).every(closed);
    };
    expect(closed(CITATION_SCHEMA)).toBe(true);
    expect(
      parseUncited({ items: [{ sentence: ' A. ', why: 'x', keys: ['@a', 'a', 'b', 'c', 'd'] }] }),
    ).toEqual([{ sentence: 'A.', why: 'x', keys: ['a', 'b', 'c'] }]);
  });

  it('sends the page, drops keys not in the library, and adds only those ticked', async () => {
    const { ctx, notes, text } = setup(PAGE);
    const action = citationCheckAction(ctx, library);
    expect(action.shows?.({ path: 'Thesis/Intro.md' })).toBe(true);
    const request = await action.ask({ path: 'Thesis/Intro.md' });
    expect(request?.attach).toEqual([{ kind: 'page', title: 'Intro', path: 'Thesis/Intro.md' }]);
    expect(request?.guidance).toContain('Never make up a key');

    const offered = await request?.answer?.use({
      items: [
        {
          sentence: 'Toll signalling drives Drosomycin in the fat body.',
          why: 'a finding from the literature',
          keys: ['lemaitre2007', 'invented2020'],
        },
        { sentence: 'MyD88 is an adaptor (see "Smith").', why: 'a fact', keys: ['smith2019'] },
        { sentence: 'Flies like fruit.', why: 'a fact', keys: ['invented2021'] },
      ],
    });
    expect(offered?.pick?.items).toEqual([
      '"Toll signalling drives Drosomycin in the fat body." @lemaitre2007',
      '"MyD88 is an adaptor (see "Smith")." @smith2019',
    ]);
    expect(offered?.check).toEqual(['Nothing in your library fits "Flies like fruit."']);

    expect(await offered?.choices[0]?.run([0])).toBe('Thesis/Intro.md');
    expect(text()).toContain('in the fat body [@lemaitre2007].');
    expect(text()).not.toContain('@smith2019');
    expect(text()).not.toContain('invented');
    expect(notes).toEqual([]);
  });

  it('says when a sentence is no longer there, and when nothing needs citing', async () => {
    const { ctx, notes, text } = setup('# Changed\n');
    const request = await citationCheckAction(ctx, library).ask({ path: 'A.md' });
    const offered = await request?.answer?.use({
      items: [{ sentence: 'Gone.', why: 'x', keys: ['smith2019'] }],
    });
    await offered?.choices[0]?.run([0]);
    expect(text()).toBe('# Changed\n');
    expect(notes[0]).toContain('1 sentence was not found');

    const none = await request?.answer?.use({ items: [] });
    expect(none?.choices).toEqual([]);
    expect(none?.preview).toContain('Every claim');
  });
});
