import type { ModuleContext } from '@core/api';
import {
  canvasName,
  exportCanvasPdf,
  gatherPreviews,
  pagePreview,
  readPalette,
} from './canvasExport';
import { DEFAULT_PALETTE } from './canvasPdf';
import type { CanvasDoc } from './canvasFile';

const DOC: CanvasDoc = {
  version: 1,
  items: [
    { id: 'a', kind: 'text', x: 0, y: 0, width: 220, height: 120, text: 'daGS' },
    { id: 'b', kind: 'page', x: 400, y: 0, width: 240, height: 140, path: 'Lab/Pilot.md' },
    { id: 'c', kind: 'page', x: 400, y: 300, width: 240, height: 140, path: 'Lab/Gone.md' },
  ],
  links: [{ id: '1', from: 'a', to: 'b', label: 'drives' }],
};

function fakeContext(): { ctx: ModuleContext; written: Map<string, Uint8Array> } {
  const written = new Map<string, Uint8Array>();
  const vault = {
    readText: (path: string) =>
      path === 'Lab/Pilot.md'
        ? Promise.resolve('---\nstart: 2026-12-01\n---\n# Pilot\n\n- A small first run\n')
        : Promise.reject(new Error('No such file')),
    readBytes: () => Promise.reject(new Error('No such file')),
    writeBytes: (path: string, data: Uint8Array) => {
      written.set(path, data);
      return Promise.resolve();
    },
    freeName: (_folder: string, base: string, ext: string) => Promise.resolve(`${base}${ext}`),
  };
  return { ctx: { vault } as unknown as ModuleContext, written };
}

describe('a page card’s first lines', () => {
  it('leaves out the frontmatter and the Markdown marks', () => {
    expect(pagePreview('---\nstart: 2026-12-01\n---\n# Pilot\n\n- A small **first** run\n')).toBe(
      'Pilot · A small first run',
    );
  });
});

describe('the name a PDF takes', () => {
  it('is the canvas’s own name', () => {
    expect(canvasName('Lab/Immune signalling.canvas.json')).toBe('Immune signalling');
    expect(canvasName('Board.canvas.json')).toBe('Board');
  });
});

describe('what is gathered from the vault', () => {
  it('reads the first lines of each page, and says when one is missing', async () => {
    const { ctx } = fakeContext();
    const previews = await gatherPreviews(ctx, DOC.items);
    expect(previews.get('b')).toBe('Pilot · A small first run');
    expect(previews.get('c')).toBe('This page could not be found.');
    expect(previews.has('a')).toBe(false);
  });

  it('falls back to the theme’s own colours where none can be read', () => {
    const palette = readPalette();
    expect(Object.keys(palette.section)).toEqual(Object.keys(DEFAULT_PALETTE.section));
  });
});

describe('writing the PDF', () => {
  it('saves it beside the canvas, under the canvas’s name', async () => {
    const { ctx, written } = fakeContext();
    const target = await exportCanvasPdf(
      ctx,
      'Lab/Board.canvas.json',
      DOC,
      { x: -40, y: -40, width: 720, height: 520 },
      { suffix: ' snip' },
    );
    expect(target).toBe('Lab/Board snip.pdf');
    const bytes = written.get(target);
    expect(bytes).toBeDefined();
    expect(new TextDecoder().decode((bytes ?? new Uint8Array()).subarray(0, 5))).toBe('%PDF-');
  });
});
