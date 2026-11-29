// @vitest-environment node
import type { AssistantToolSpec } from '@core/api';
import { citedKeys, draftAction, summariseAction, unknownKeys, withSummary } from './pageActions';
import { SettingsStore } from './settings';
import { fakeVault } from './testing';

describe('a summary near the top of a page', () => {
  it('goes in a box after the properties and title', () => {
    expect(
      withSummary(
        '---\ntags: [lab]\n---\n# Plan\n\nCrosses next week.\n',
        'About crosses.\n\n- Monday',
      ),
    ).toBe(
      '---\ntags: [lab]\n---\n# Plan\n\n> **Summary**\n>\n> About crosses.\n>\n> - Monday\n\nCrosses next week.\n',
    );
    expect(withSummary('Just text.\n', 'Short.')).toBe(
      '> **Summary**\n>\n> Short.\n\nJust text.\n',
    );
  });

  it('replaces an earlier summary and keeps the rest of the page', () => {
    const once = withSummary('# Plan\n\nBody.\n\n## Later\n\nMore.\n', 'Old.\n\n- One');
    expect(withSummary(once, 'New.')).toBe(
      '# Plan\n\n> **Summary**\n>\n> New.\n\nBody.\n\n## Later\n\nMore.\n',
    );
  });
});

describe('citations in a draft', () => {
  it('finds each key once, in single and grouped citations', () => {
    expect(citedKeys('Rises [@smith2019toll]. Both [@a; @b, p. 3]. Again [@a]. Not @me.')).toEqual([
      'smith2019toll',
      'a',
      'b',
    ]);
  });

  it('checks keys with the reference tool, or says it could not', async () => {
    const details: AssistantToolSpec = {
      id: 'references.details',
      title: '',
      description: '',
      input: {},
      run: (input) =>
        Promise.resolve({
          text: input['key'] === 'real' ? '@real: Smith (2019)' : 'No reference has the key x.',
        }),
    };
    const on = fakeVault({}, { tools: [details] });
    expect(await unknownKeys(on.ctx, ['real', 'made2020up'])).toEqual(['made2020up']);
    expect(await unknownKeys(fakeVault({}).ctx, ['real'])).toBeNull();
  });
});

describe("Morgan's options on pages", () => {
  it('summarises a page, but never one in a private folder', async () => {
    const vault = fakeVault({
      'Lab/Plan.md': '---\nid: 1\n---\n# Plan\n\nCrosses next week.\n',
      'Admin/Pay.md': '# Pay\n',
    });
    const store = new SettingsStore(vault.ctx);
    await store.save({ ...(await store.load()), privateFolders: ['Admin'] });
    const action = summariseAction(vault.ctx, store);
    expect(action.shows?.({ path: 'Lab/Plan.md' })).toBe(true);
    expect(action.shows?.({ path: 'Morgan/2026-11-28 Chat.md' })).toBe(false);
    await expect(Promise.resolve(action.ask({ path: 'Admin/Pay.md' }))).rejects.toThrow('private');

    const request = await action.ask({ path: 'Lab/Plan.md' });
    expect(request?.brief).toBe('Summarise "Plan".');
    expect(request?.question).not.toContain('Crosses');
    expect(request?.guidance).toContain('# Plan\n\nCrosses next week.');
    expect(request?.guidance).not.toContain('id: 1');
    const offered = await request?.answer?.use({ summary: '- Crosses next week' });
    expect(offered?.choices.map((c) => c.label)).toEqual([
      'Add to the top of the page',
      'Add as a new page',
    ]);
  });

  it('drafts from what the person types, flagging keys not in the library', async () => {
    const action = draftAction(fakeVault({}).ctx);
    expect(action.typeFirst).toBe(true);
    const request = await action.ask({ path: 'Thesis/Methods.md' });
    expect(request?.question).toBe('Draft ');
    expect(request?.guidance).toContain('Never make up a key');
    const offered = await request?.answer?.use({ draft: 'Flies were reared at 25 °C [@x2020].' });
    expect(offered?.preview).toBe('Flies were reared at 25 °C [@x2020].');
    expect(offered?.check).toEqual([
      'References is off, so the citations could not be checked against your library.',
    ]);
  });
});
