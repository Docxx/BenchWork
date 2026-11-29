// @vitest-environment node
import type { AssistantToolSpec, ModuleContext } from '@core/api';
import { parseCanvas, serialiseCanvas, type CanvasDoc } from './canvasFile';
import { mapTree, outlineAction } from './outlineAction';

const MAP: CanvasDoc = {
  version: 1,
  items: [
    {
      id: 'root',
      kind: 'text',
      text: '# Toll in the fat body',
      x: 0,
      y: 0,
      width: 200,
      height: 100,
    },
    {
      id: 'reporter',
      kind: 'text',
      text: 'The **Drs-GFP** reporter',
      x: 300,
      y: 0,
      width: 200,
      height: 100,
    },
    {
      id: 'myd88',
      kind: 'page',
      path: 'Lab/Myd88 knockdown.md',
      x: 300,
      y: 200,
      width: 200,
      height: 100,
    },
    {
      id: 'finding',
      kind: 'text',
      text: 'Drs-GFP rises after infection.',
      source: 'Papers/Drs.pdf',
      heading: 'page=3',
      x: 600,
      y: 0,
      width: 200,
      height: 100,
    },
    { id: 'pic', kind: 'image', path: 'a.png', x: 0, y: 400, width: 100, height: 100 },
    {
      id: 'idea',
      kind: 'text',
      text: 'Waiting',
      suggested: 'b1',
      x: 0,
      y: 600,
      width: 100,
      height: 100,
    },
  ],
  links: [
    { id: 'l1', from: 'root', to: 'reporter' },
    { id: 'l2', from: 'root', to: 'myd88' },
    { id: 'l3', from: 'reporter', to: 'finding' },
    { id: 'l4', from: 'myd88', to: 'root' },
  ],
};

function setup(chosenTools: AssistantToolSpec[] = []) {
  const files = new Map([['Maps/Toll.canvas.json', serialiseCanvas(MAP)]]);
  const created: { folder: string; title: string; body: string | undefined }[] = [];
  const ctx = {
    vault: {
      readText: (path: string) => Promise.resolve(files.get(path) ?? ''),
      writeText: (path: string, text: string) => {
        files.set(path, text);
        return Promise.resolve();
      },
    },
    assistant: { tools: () => chosenTools, readable: () => true },
    app: {
      createPage: (folder: string, title: string, _t: unknown, content?: { body?: string }) => {
        created.push({ folder, title, body: content?.body });
        return Promise.resolve(`${folder}/${title}.md`);
      },
    },
  } as unknown as ModuleContext;
  return { ctx, files, created };
}

describe('a map for the outline', () => {
  it('is an indented tree with what each card links to, leaving out pictures and suggestions', () => {
    expect(mapTree(MAP, null)).toBe(
      [
        '- Toll in the fat body',
        '  - The Drs-GFP reporter',
        '    - Drs-GFP rises after infection. (links: Papers/Drs.pdf p. 3)',
        '  - Myd88 knockdown (links: Lab/Myd88 knockdown.md)',
      ].join('\n'),
    );
  });

  it('leaves out links to files the assistant may not read', () => {
    const tree = mapTree(MAP, null, (path) => !path.startsWith('Lab/'));
    expect(tree).toContain('  - Myd88 knockdown');
    expect(tree).not.toContain('Lab/Myd88 knockdown.md');
    expect(tree).toContain('(links: Papers/Drs.pdf p. 3)');
  });

  it('starts from the chosen card when there is one', () => {
    expect(mapTree(MAP, 'reporter')).toBe(
      '- The Drs-GFP reporter\n  - Drs-GFP rises after infection. (links: Papers/Drs.pdf p. 3)',
    );
    expect(mapTree({ version: 1, items: [], links: [] }, null)).toBe('The map is empty.');
  });
});

describe('Make an outline page', () => {
  it('asks for the whole map, or the branch chosen, with the tree in the guidance', async () => {
    const { ctx } = setup();
    const action = outlineAction(ctx);
    expect(action.shows?.({ path: 'Maps/Toll.canvas.json' })).toBe(true);
    const whole = await action.ask({ path: 'Maps/Toll.canvas.json', data: {} });
    expect(whole?.brief).toBe('Make an outline page from the map "Toll".');
    expect(whole?.guidance).toContain('- Toll in the fat body');
    expect(whole?.guidance).toContain('Never make up a key');
    const branch = await action.ask({
      path: 'Maps/Toll.canvas.json',
      data: { selected: 'reporter' },
    });
    expect(branch?.brief).toBe('Make an outline page from "The Drs-GFP reporter" on the map.');
    expect(branch?.guidance).not.toContain('Myd88');
  });

  it('flags keys not in the library, and adds the page linked on the map', async () => {
    const details: AssistantToolSpec = {
      id: 'references.details',
      title: '',
      description: '',
      input: {},
      run: (input) =>
        Promise.resolve({ text: input['key'] === 'real' ? '@real' : 'No reference has the key.' }),
    };
    const { ctx, files, created } = setup([details]);
    const request = await outlineAction(ctx).ask({
      path: 'Maps/Toll.canvas.json',
      data: { selected: 'reporter' },
    });
    const offered = await request?.answer?.use({
      outline: '## The reporter\n\nWhy Drs-GFP.\n\nDraw on: [[Lab/Drs]] [@real; @made2020up]',
    });
    expect(offered?.check).toEqual(['@made2020up is not in your reference library']);
    expect(offered?.choices.map((c) => c.label)).toEqual([
      'Add as a new page',
      'Add as a new page, linked on the map',
    ]);

    expect(await offered?.choices[1]?.run([])).toBe('Maps/The Drs-GFP reporter outline.md');
    expect(created[0]?.body).toContain('## The reporter');
    const doc = parseCanvas(files.get('Maps/Toll.canvas.json') ?? '');
    const card = doc.items.find((i) => i.kind === 'page' && i.path?.endsWith('outline.md'));
    expect(card?.['suggested']).toBeUndefined();
    expect(doc.links.some((l) => l.from === 'reporter' && l.to === card?.id)).toBe(true);
  });
});
