// @vitest-environment node
import type { ModuleContext } from '@core/api';
import { parseCanvas, serialiseCanvas } from './canvasFile';
import {
  addPaperAction,
  addToMapAction,
  branchesAction,
  paperRequest,
  parseBranches,
  takeChanges,
} from './paperAction';

const MAP = serialiseCanvas({
  version: 1,
  items: [{ id: 'toll', kind: 'text', text: 'Toll pathway', x: 0, y: 0, width: 200, height: 100 }],
  links: [],
});

const ANSWER = {
  summary: 'About Toll.',
  paper_under: 'toll',
  findings: [{ text: 'Drs-GFP rises.', page: 2, under: 'toll', new_branch: '' }],
  figures: [],
};

function fakeCtx(files: Record<string, string>, chosen: string | null) {
  const vault = new Map(Object.entries(files));
  const opened: string[] = [];
  const asked: { title: string; options: readonly { value: string }[] }[] = [];
  const dir = (folder: string) => {
    const prefix = folder === '' ? '' : `${folder}/`;
    const names = new Map<string, boolean>();
    for (const path of vault.keys()) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      const [name = '', ...more] = rest.split('/');
      names.set(name, more.length > 0);
    }
    return [...names].map(([name, isDir]) => ({
      name,
      path: `${prefix}${name}`,
      isDir,
      size: 0,
      modified: null,
    }));
  };
  const ctx = {
    assistant: { readable: () => true },
    vault: {
      readText: (path: string) => {
        const text = vault.get(path);
        return text === undefined ? Promise.reject(new Error('missing')) : Promise.resolve(text);
      },
      writeText: (path: string, text: string) => {
        vault.set(path, text);
        return Promise.resolve();
      },
      listDir: (folder: string) => Promise.resolve(dir(folder)),
    },
    app: {
      open: (path: string) => {
        opened.push(path);
        return Promise.resolve();
      },
      choose: (options: { title: string; options: readonly { value: string }[] }) => {
        asked.push(options);
        return Promise.resolve(chosen);
      },
    },
  } as unknown as ModuleContext;
  return { ctx, vault, opened, asked };
}

describe('adding a paper to a map', () => {
  it('asks with the paper, the map outline and figures already chosen', async () => {
    const { ctx } = fakeCtx(
      {
        'Maps/Immunity.canvas.json': MAP,
        'Papers/Drs.pdf': '%PDF',
        'Papers/Drs.pdf.annot.json': JSON.stringify({
          version: 1,
          pages: {
            '4': {
              strokes: [],
              highlights: [{ figure: 'attachments/Figures/f.png', text: 'Fig. 3' }],
            },
          },
        }),
      },
      null,
    );
    const request = await paperRequest(ctx, 'Papers/Drs.pdf', 'Maps/Immunity.canvas.json');
    expect(request.attach).toEqual([{ kind: 'pdf', title: 'Drs', path: 'Papers/Drs.pdf' }]);
    expect(request.question).toContain('toll: Toll pathway');
    expect(request.question).toContain('- attachments/Figures/f.png (page 4): Fig. 3');
    expect(request.question).toContain('my mind map "Immunity"');
  });

  it('writes the suggestions into a map that is not open, then opens it', async () => {
    const { ctx, vault, opened } = fakeCtx(
      { 'Maps/Immunity.canvas.json': MAP, 'Papers/Drs.pdf': '%PDF' },
      null,
    );
    const request = await paperRequest(ctx, 'Papers/Drs.pdf', 'Maps/Immunity.canvas.json');
    expect(await request.answer?.use(ANSWER)).toBeUndefined();
    const doc = parseCanvas(vault.get('Maps/Immunity.canvas.json') ?? '');
    expect(doc.items.filter((i) => i['suggested'] !== undefined)).toHaveLength(2);
    expect(opened).toEqual(['Maps/Immunity.canvas.json']);
    await expect(Promise.resolve(request.answer?.use({}))).rejects.toThrow('Nothing came back');
  });

  it('hands the suggestions to a map open in the editor instead', async () => {
    const { ctx, vault } = fakeCtx(
      { 'Maps/Immunity.canvas.json': MAP, 'Papers/Drs.pdf': '%PDF' },
      null,
    );
    const taken: number[] = [];
    const stop = takeChanges('Maps/Immunity.canvas.json', (change) => {
      taken.push(change(parseCanvas(MAP)).items.length);
    });
    const request = await paperRequest(ctx, 'Papers/Drs.pdf', 'Maps/Immunity.canvas.json');
    await request.answer?.use(ANSWER);
    stop();
    expect(taken).toEqual([3]);
    expect(vault.get('Maps/Immunity.canvas.json')).toBe(MAP);
  });

  it('chooses a paper on a map, or a map on a paper, and stops quietly if cancelled', async () => {
    const files = {
      'Maps/Immunity.canvas.json': MAP,
      'Papers/Drs.pdf': '%PDF',
      '.benchwork/x.pdf': '%PDF',
    };
    const onMap = fakeCtx(files, 'Papers/Drs.pdf');
    const action = addPaperAction(onMap.ctx);
    expect(action.shows?.({ path: 'Maps/Immunity.canvas.json' })).toBe(true);
    const request = await action.ask({ path: 'Maps/Immunity.canvas.json' });
    expect(request?.attach?.[0]?.path).toBe('Papers/Drs.pdf');
    // Hidden folders are not offered.
    expect(onMap.asked[0]?.options.map((o) => o.value)).toEqual(['Papers/Drs.pdf']);

    const cancelled = fakeCtx(files, null);
    expect(await addToMapAction(cancelled.ctx).ask({ path: 'Papers/Drs.pdf' })).toBeNull();
    expect(cancelled.asked[0]?.options.map((o) => o.value)).toEqual(['Maps/Immunity.canvas.json']);

    await expect(
      Promise.resolve(addToMapAction(fakeCtx({}, null).ctx).ask({ path: 'a.pdf' })),
    ).rejects.toThrow('Make a canvas first');
  });
});

describe('branches from my notes', () => {
  it('reads branches, keeping only safe note paths', () => {
    expect(
      parseBranches({
        branches: [
          { text: ' Spätzle cleavage ', source: 'Lab/Spz.md' },
          { text: 'Odd', source: '../secret.md' },
          { text: '', source: 'x.md' },
        ],
      }),
    ).toEqual([
      { text: 'Spätzle cleavage', link: 'Lab/Spz.md' },
      { text: 'Odd', link: '' },
    ]);
  });

  it('shows for one chosen card, and suggests cards under it', async () => {
    const { ctx, vault, opened } = fakeCtx({ 'Maps/Immunity.canvas.json': MAP }, null);
    const action = branchesAction(ctx);
    expect(action.shows?.({ path: 'Maps/Immunity.canvas.json', data: {} })).toBe(false);
    const target = { path: 'Maps/Immunity.canvas.json', data: { selected: 'toll' } };
    expect(action.shows?.(target)).toBe(true);
    const request = await action.ask(target);
    expect(request?.brief).toBe('Suggest branches for "Toll pathway" from my notes.');
    await request?.answer?.use({
      branches: [
        { text: 'Spätzle cleavage', source: 'Lab/Spz.md' },
        { text: 'Necrotic', source: '' },
      ],
    });
    const doc = parseCanvas(vault.get('Maps/Immunity.canvas.json') ?? '');
    const added = doc.items.filter((i) => i['suggested'] !== undefined);
    expect(added.map((i) => i.text)).toEqual(['Spätzle cleavage', 'Necrotic']);
    expect(added[0]?.['link']).toBe('Lab/Spz.md');
    expect(doc.links.filter((l) => l.from === 'toll')).toHaveLength(2);
    expect(opened).toEqual(['Maps/Immunity.canvas.json']);
  });
});
