// @vitest-environment node
import {
  canvasToPdf,
  cardLines,
  DEFAULT_PALETTE,
  fillOf,
  itemsIn,
  MARGIN_PX,
  MM_PER_PX,
  mix,
  pageFor,
  regionOf,
  rgb,
  strokeOf,
} from './canvasPdf';
import { cardLook, CARD_DEFAULTS } from './canvasStyle';
import type { CanvasDoc, CanvasItem } from './canvasFile';

const card = (over: Partial<CanvasItem> = {}): CanvasItem => ({
  id: over.id ?? 'a',
  kind: 'text',
  x: 0,
  y: 0,
  width: 220,
  height: 120,
  ...over,
});

describe('the page a canvas PDF needs', () => {
  it('is the region at its own size on screen', () => {
    const page = pageFor({ x: 10, y: 10, width: 800, height: 600 });
    expect(page.perPx).toBeCloseTo(MM_PER_PX);
    expect(page.width).toBeCloseTo(800 * MM_PER_PX);
    expect(page.height).toBeCloseTo(600 * MM_PER_PX);
  });

  it('shrinks a region too big for a PDF page, keeping its shape', () => {
    const page = pageFor({ x: 0, y: 0, width: 60000, height: 30000 });
    expect(Math.max(page.width, page.height)).toBeCloseTo(5000);
    expect(page.width / page.height).toBeCloseTo(2);
    expect(page.perPx).toBeLessThan(MM_PER_PX);
  });

  it('never gives a page too small to open', () => {
    const page = pageFor({ x: 0, y: 0, width: 4, height: 4 });
    expect(page.width).toBeGreaterThanOrEqual(20);
  });

  it('does not depend on how far the canvas is zoomed', () => {
    // The region is in canvas pixels, so the same snip gives the same page
    // whether it was dragged out zoomed in or zoomed right out.
    expect(pageFor({ x: 0, y: 0, width: 1000, height: 500 })).toEqual(
      pageFor({ x: 4000, y: -900, width: 1000, height: 500 }),
    );
  });
});

describe('what a region covers', () => {
  it('is the cards with room to spare around them', () => {
    expect(regionOf([card({ x: 100, y: 50 })])).toEqual({
      x: 100 - MARGIN_PX,
      y: 50 - MARGIN_PX,
      width: 220 + MARGIN_PX * 2,
      height: 120 + MARGIN_PX * 2,
    });
    expect(regionOf([])).toBeNull();
  });

  it('holds every card that overlaps it, whole or in part', () => {
    const items = [
      card({ id: 'in', x: 0, y: 0 }),
      card({ id: 'edge', x: 200, y: 100 }),
      card({ id: 'out', x: 900, y: 900 }),
    ];
    const ids = itemsIn(items, { x: 0, y: 0, width: 300, height: 200 }).map((i) => i.id);
    expect(ids).toEqual(['in', 'edge']);
  });
});

describe('colours', () => {
  it('reads hex and the browser’s own rgb()', () => {
    expect(rgb('#ffffff')).toEqual([255, 255, 255]);
    expect(rgb('#abc')).toEqual([170, 187, 204]);
    expect(rgb('rgb(10, 20, 30)')).toEqual([10, 20, 30]);
    expect(rgb('rgba(10 20 30 / 0.5)')).toEqual([10, 20, 30]);
    expect(rgb('not a colour')).toEqual([0, 0, 0]);
  });

  it('mixes as the board does', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toEqual([128, 128, 128]);
    expect(mix('#000000', '#ffffff', 0)).toEqual([255, 255, 255]);
  });

  it('gives a see-through card no fill, and a plain card the surface', () => {
    expect(fillOf(cardLook(card({ fill: 'none' })), DEFAULT_PALETTE)).toBeNull();
    expect(fillOf(cardLook(card()), DEFAULT_PALETTE)).toEqual(rgb(DEFAULT_PALETTE.surface));
    expect(fillOf(cardLook(card({ fill: 'teal' })), DEFAULT_PALETTE)).not.toBeNull();
  });

  it('gives a card with no border no edge', () => {
    expect(strokeOf({ ...CARD_DEFAULTS, border: 'none' }, DEFAULT_PALETTE)).toBeNull();
    expect(strokeOf(CARD_DEFAULTS, DEFAULT_PALETTE)).toEqual(rgb(DEFAULT_PALETTE.border));
    expect(strokeOf({ ...CARD_DEFAULTS, borderColour: 'red' }, DEFAULT_PALETTE)).toEqual(
      rgb(DEFAULT_PALETTE.section.red),
    );
  });
});

describe('a card’s words', () => {
  it('keeps plain text as it was written', () => {
    expect(cardLines(card({ text: 'Toll\nIMD' }))).toEqual([
      { text: 'Toll', bold: false, scale: 1 },
      { text: 'IMD', bold: false, scale: 1 },
    ]);
  });

  it('draws Markdown headings bold and bullets as bullets', () => {
    const lines = cardLines(
      card({ format: 'markdown', text: '## Toll pathway\n\n- **Dif** moves in\n- Drs goes up' }),
    );
    expect(lines[0]).toEqual({ text: 'Toll pathway', bold: true, scale: 1.2 });
    expect(lines.map((l) => l.text)).toContain('• Dif moves in');
    expect(lines.map((l) => l.text)).toContain('• Drs goes up');
  });

  it('is empty for an empty card', () => {
    expect(cardLines(card({ text: '' }))).toEqual([]);
  });
});

describe('the PDF itself', () => {
  const doc: CanvasDoc = {
    version: 1,
    items: [
      card({ id: 'a', text: '# Driver\n\n- daGS', format: 'markdown', fill: 'green' }),
      card({ id: 'b', x: 500, y: 300, text: 'Responder', shape: 'ellipse', textSize: 'large' }),
      card({ id: 'c', x: 0, y: 400, text: 'Decide', shape: 'diamond', border: 'dashed' }),
      card({ id: 'd', x: 500, y: 0, kind: 'page', path: 'Notes/RU486.md' }),
      card({ id: 'e', x: 900, y: 400, kind: 'file', path: 'data/counts.csv' }),
      card({ id: 'f', x: 900, y: 0, kind: 'image', path: 'attachments/missing.png' }),
      card({ id: 'g', x: 300, y: 700, kind: 'ink' }),
    ],
    links: [
      { id: '1', from: 'a', to: 'b', label: 'activates' },
      { id: '2', from: 'b', to: 'c', path: 'straight', ends: 'both', colour: 'red' },
      { id: '3', from: 'c', to: 'd', path: 'step', line: 'dashed', width: 'thick' },
      { id: '4', from: 'd', to: 'e', path: 'smooth', line: 'dotted', ends: 'none' },
    ],
  };

  it('draws every kind of card and arrow', async () => {
    const region = regionOf(doc.items);
    expect(region).not.toBeNull();
    const bytes = await canvasToPdf(doc, {
      region: region ?? { x: 0, y: 0, width: 1, height: 1 },
      previews: new Map([['d', 'RU486 fed at 400 µg/ml']]),
    });
    expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe('%PDF-');
    expect(bytes.length).toBeGreaterThan(1000);
  });

  it('exports a snipped part on a page of that part’s size', async () => {
    const snip = { x: 450, y: 250, width: 400, height: 300 };
    const bytes = await canvasToPdf(doc, { region: snip });
    const text = new TextDecoder('latin1').decode(bytes);
    const box = /\/MediaBox \[([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)\]/.exec(text);
    expect(box).not.toBeNull();
    // Points, from millimetres: 400 px wide at 96 dots to the inch is 300 pt.
    expect(Number(box?.[3])).toBeCloseTo(300, 0);
    expect(Number(box?.[4])).toBeCloseTo(225, 0);
  });

  it('leaves out arrows to cards outside the snip', async () => {
    const only = { x: -40, y: -40, width: 300, height: 200 };
    const bytes = await canvasToPdf(doc, { region: only });
    expect(bytes.length).toBeGreaterThan(500);
  });
});
