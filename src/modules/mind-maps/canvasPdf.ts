/**
 * A canvas as a PDF: the cards, arrows and pictures drawn again as shapes
 * and text, not as a screenshot. Nothing is taken from the screen, so what
 * is exported does not depend on how far the canvas is zoomed out: a part
 * snipped from a map seen whole comes out just as sharp as one snipped
 * close up. Text and shapes stay vector, so the PDF prints at any size;
 * pictures go in at their own resolution.
 *
 * Shapes, colours and text sizes follow canvasStyle.ts, so a PDF looks like
 * the board it came from. Curved arrows are drawn as one curve rather than
 * React Flow's own path, so very long arrows can bend a little differently.
 */

import {
  arrowLook,
  cardLook,
  COLOURS,
  SEE_THROUGH,
  type ArrowLook,
  type CardLook,
  type Colour,
  type Side,
  type TextSize,
} from './canvasStyle';
import { asSide, boundsOf, facingSides, sideAnchor, sideStep, type Box } from './canvasGeometry';
import { isFormatted, type CanvasDoc, type CanvasItem, type CanvasLink } from './canvasFile';
import { plainText } from './outline';

/** One canvas pixel, in millimetres: a CSS pixel at 96 dots to the inch. */
export const MM_PER_PX = 25.4 / 96;
/** The longest a page side may be, in millimetres; PDF itself stops near 5080. */
const MAX_SIDE = 5000;
/** The shortest a page side may be, so a snip of one small card still opens well. */
const MIN_SIDE = 20;
/** Blank space left around the cards, in canvas pixels. */
export const MARGIN_PX = 40;

/** A picture to put in the PDF, with the size it was drawn at. */
export interface PdfImage {
  /** A data address, as `ctx.vault` bytes turned into one. */
  data: string;
  format: 'PNG' | 'JPEG';
  width: number;
  height: number;
}

/** The theme's colours, read from the running app or taken from below. */
export interface Palette {
  text: string;
  muted: string;
  surface: string;
  border: string;
  bg: string;
  section: Record<Colour, string>;
}

/** BenchWork's light theme, for tests and for a device that cannot be asked. */
export const DEFAULT_PALETTE: Palette = {
  text: '#1d2725',
  muted: '#6b7470',
  surface: '#efede7',
  border: '#e2dfd7',
  bg: '#f8f7f3',
  section: {
    red: '#d1495b',
    orange: '#c8794f',
    yellow: '#c99a1e',
    green: '#5b8a5a',
    teal: '#2a9d8f',
    blue: '#4a78b8',
    purple: '#8a7cb8',
    pink: '#ac4b88',
    grey: '#8c959f',
  },
};

export interface CanvasPdfOptions {
  /** The part of the canvas to export, in canvas pixels. */
  region: Box;
  palette?: Palette;
  /** The canvas's own background colour, or null for the theme's page colour. */
  background?: string | null;
  /** Pictures by vault path, for image cards. */
  images?: Map<string, PdfImage>;
  /** First lines of a page, by card id, as the card shows them. */
  previews?: Map<string, string>;
}

// ---- Colours ----

const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

/**
 * A colour as three numbers: `#rgb`, `#rrggbb`, or the `rgb(…)` a browser
 * gives for a theme colour. Black if it cannot be read.
 */
export function rgb(hex: string): [number, number, number] {
  const browser = /^rgba?\(([^)]+)\)$/i.exec(hex.trim());
  if (browser) {
    const parts = (browser[1] ?? '')
      .split(/[\s,/]+/)
      .filter((p) => p !== '')
      .map((p) => (p.endsWith('%') ? (parseFloat(p) * 255) / 100 : parseFloat(p)));
    return [clamp255(parts[0] ?? 0), clamp255(parts[1] ?? 0), clamp255(parts[2] ?? 0)];
  }
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(hex.trim());
  if (short) {
    return [1, 2, 3].map((i) => parseInt((short[i] ?? '0').repeat(2), 16)) as [
      number,
      number,
      number,
    ];
  }
  const full = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!full) return [0, 0, 0];
  const n = parseInt(full[1] ?? '0', 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** `share` per cent of `a` over `b`, as the board's own colour mixes do. */
export function mix(a: string, b: string, share: number): [number, number, number] {
  const [ar, ag, ab] = rgb(a);
  const [br, bg, bb] = rgb(b);
  const f = Math.max(0, Math.min(1, share));
  return [
    clamp255(ar * f + br * (1 - f)),
    clamp255(ag * f + bg * (1 - f)),
    clamp255(ab * f + bb * (1 - f)),
  ];
}

const WHITE: [number, number, number] = [255, 255, 255];

/** A card's fill, or null where what is behind it shows through. */
export function fillOf(look: CardLook, palette: Palette): [number, number, number] | null {
  if (look.fill === SEE_THROUGH) return null;
  if (look.fill === null) return rgb(palette.surface);
  return mix(palette.section[look.fill], palette.surface, 0.45);
}

/** A card's edge colour, or null where it has none. */
export function strokeOf(look: CardLook, palette: Palette): [number, number, number] | null {
  if (look.border === 'none') return null;
  if (look.borderColour !== null) return rgb(palette.section[look.borderColour]);
  if (look.fill !== null && look.fill !== SEE_THROUGH)
    return mix(palette.section[look.fill], palette.text, 0.8);
  return rgb(palette.border);
}

// ---- Text ----

/** Text sizes as the board draws them, in canvas pixels (1rem is 16 px). */
export const TEXT_PX: Record<TextSize, number> = {
  small: 12,
  normal: 13.6,
  large: 16.8,
  huge: 24,
};

export interface TextLine {
  text: string;
  bold: boolean;
  /** How much bigger than the card's text size this line is. */
  scale: number;
}

const HEADING = /^(#{1,6})[ \t]+(.+?)[ \t]*#*$/;
const BULLET = /^([ \t]*)(?:[-*+]|\d+[.)])[ \t]+(.*)$/;

/**
 * A card's text as lines to draw: Markdown marks taken off, headings bold,
 * bullets kept as bullets. Formatting the board shows (bold or italic in the
 * middle of a line) comes out as plain words.
 */
export function cardLines(item: CanvasItem): TextLine[] {
  const text = item.text ?? '';
  if (text === '') return [];
  const lines: TextLine[] = [];
  let inCode = false;
  for (const raw of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(raw)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      lines.push({ text: raw, bold: false, scale: 1 });
      continue;
    }
    if (!isFormatted(item)) {
      lines.push({ text: raw, bold: false, scale: 1 });
      continue;
    }
    const heading = HEADING.exec(raw);
    if (heading) {
      const level = (heading[1] ?? '#').length;
      lines.push({
        text: plainText(heading[2] ?? ''),
        bold: true,
        scale: level <= 2 ? 1.2 : 1.05,
      });
      continue;
    }
    const bullet = BULLET.exec(raw);
    if (bullet) {
      const depth = Math.floor((bullet[1] ?? '').replace(/\t/g, '    ').length / 2);
      lines.push({
        text: `${'   '.repeat(depth)}• ${plainText(bullet[2] ?? '')}`,
        bold: false,
        scale: 1,
      });
      continue;
    }
    lines.push({ text: plainText(raw.replace(/^>\s?/, '')), bold: false, scale: 1 });
  }
  // Blank lines at either end add nothing to a card.
  while (lines.length > 0 && (lines[0]?.text ?? '') === '') lines.shift();
  while (lines.length > 0 && (lines.at(-1)?.text ?? '') === '') lines.pop();
  return lines;
}

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

// ---- The page ----

export interface PageSize {
  /** The page, in millimetres. */
  width: number;
  height: number;
  /** Millimetres per canvas pixel: less than one page pixel for a huge region. */
  perPx: number;
}

/**
 * The page a region needs: its own size at 96 dots to the inch, made smaller
 * if that would be past what a PDF page can be. Making it smaller costs no
 * sharpness, because everything on it is drawn as shapes and text.
 */
export function pageFor(region: Box): PageSize {
  const w = Math.max(1, region.width);
  const h = Math.max(1, region.height);
  const longest = Math.max(w, h) * MM_PER_PX;
  const shrink = longest > MAX_SIDE ? MAX_SIDE / longest : 1;
  const perPx = MM_PER_PX * shrink;
  return {
    width: Math.max(MIN_SIDE, w * perPx),
    height: Math.max(MIN_SIDE, h * perPx),
    perPx,
  };
}

/** The box around the given cards with room to spare, or null if there are none. */
export function regionOf(items: readonly CanvasItem[], margin = MARGIN_PX): Box | null {
  const bounds = boundsOf(items);
  if (bounds === null) return null;
  return {
    x: bounds.x - margin,
    y: bounds.y - margin,
    width: bounds.width + margin * 2,
    height: bounds.height + margin * 2,
  };
}

/** The cards a region shows: those that overlap it at all. */
export function itemsIn(items: readonly CanvasItem[], region: Box): CanvasItem[] {
  return items.filter(
    (i) =>
      i.x < region.x + region.width &&
      i.x + i.width > region.x &&
      i.y < region.y + region.height &&
      i.y + i.height > region.y,
  );
}

const STROKE_PX: Record<ArrowLook['width'], number> = { thin: 1, medium: 2, thick: 4 };
const DASH_PX: Record<ArrowLook['line'], number[]> = {
  solid: [],
  dashed: [8, 5],
  dotted: [1, 5],
};
const BORDER_DASH_PX: Record<CardLook['border'], number[]> = {
  solid: [],
  dashed: [6, 4],
  dotted: [1, 4],
  none: [],
};

/** Points along a canvas colour name, for an arrow. */
function arrowColour(look: ArrowLook, palette: Palette): [number, number, number] {
  return look.colour === null
    ? mix(palette.text, palette.surface, 0.65)
    : rgb(palette.section[look.colour]);
}

export function isColour(value: unknown): value is Colour {
  return typeof value === 'string' && (COLOURS as readonly string[]).includes(value);
}

/**
 * The canvas, or the part of it in `region`, as a one-page PDF.
 * Everything is placed from the file itself, never from the screen.
 */
export async function canvasToPdf(doc: CanvasDoc, options: CanvasPdfOptions): Promise<Uint8Array> {
  const { jsPDF } = await import('jspdf');
  const palette = options.palette ?? DEFAULT_PALETTE;
  const images = options.images ?? new Map<string, PdfImage>();
  const previews = options.previews ?? new Map<string, string>();
  const region = options.region;
  const page = pageFor(region);
  const pdf = new jsPDF({
    unit: 'mm',
    format: [page.width, page.height],
    orientation: page.width >= page.height ? 'landscape' : 'portrait',
    compress: true,
  });
  pdf.setFont('helvetica', 'normal');

  /** Canvas pixels to millimetres on the page. */
  const mm = (px: number) => px * page.perPx;
  /** A point on the canvas, as a point on the page. */
  const at = (x: number, y: number): [number, number] => [mm(x - region.x), mm(y - region.y)];
  /** A text size in canvas pixels, as points. */
  const pt = (px: number) => mm(px) * (72 / 25.4);
  const dash = (pattern: number[]) => {
    pdf.setLineDashPattern(
      pattern.map((p) => mm(p)),
      0,
    );
  };

  // The page itself.
  pdf.setFillColor(...(options.background ? rgb(options.background) : rgb(palette.bg)));
  pdf.rect(0, 0, page.width, page.height, 'F');

  const shown = itemsIn(doc.items, region);
  const onPage = new Set(shown.map((i) => i.id));
  const boxOf = new Map(shown.map((i) => [i.id, i]));

  // ---- Arrows, under the cards, as on the board ----
  for (const link of doc.links) {
    if (!onPage.has(link.from) || !onPage.has(link.to)) continue;
    const from = boxOf.get(link.from);
    const to = boxOf.get(link.to);
    if (!from || !to) continue;
    drawArrow(link, from, to);
  }

  // ---- Cards ----
  for (const item of shown) drawCard(item);

  return new Uint8Array(pdf.output('arraybuffer'));

  // ---- Drawing ----

  function drawCard(item: CanvasItem): void {
    const look = cardLook(item);
    const fill = fillOf(look, palette);
    const stroke = strokeOf(look, palette);
    const [x, y] = at(item.x, item.y);
    const w = mm(item.width);
    const h = mm(item.height);
    if (fill) pdf.setFillColor(...fill);
    if (stroke) {
      pdf.setDrawColor(...stroke);
      pdf.setLineWidth(mm(look.border === 'dotted' ? 2 : 1));
    }
    const style = fill && stroke ? 'FD' : fill ? 'F' : stroke ? 'S' : null;
    dash(BORDER_DASH_PX[look.border]);
    if (style !== null) {
      switch (look.shape) {
        case 'ellipse':
          pdf.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, style);
          break;
        case 'diamond':
          pdf.lines(
            [
              [w / 2, h / 2],
              [-w / 2, h / 2],
              [-w / 2, -h / 2],
              [w / 2, -h / 2],
            ],
            x + w / 2,
            y,
            [1, 1],
            style,
            true,
          );
          break;
        case 'pill':
          pdf.roundedRect(x, y, w, h, Math.min(w, h) / 2, Math.min(w, h) / 2, style);
          break;
        case 'rectangle':
          pdf.rect(x, y, w, h, style);
          break;
        default:
          pdf.roundedRect(x, y, w, h, mm(8), mm(8), style);
      }
    }
    dash([]);

    // What it says. Padding follows the board: a little more in a round shape.
    const padX =
      look.shape === 'ellipse'
        ? item.width * 0.15
        : look.shape === 'diamond'
          ? item.width * 0.25
          : look.shape === 'pill'
            ? 17.6
            : 10.4;
    const inner = {
      x: item.x + padX,
      y: item.y + 8,
      width: Math.max(4, item.width - padX * 2),
      height: Math.max(4, item.height - 16),
    };
    const centred = look.shape === 'ellipse' || look.shape === 'diamond';
    switch (item.kind) {
      case 'image':
        drawImage(item, inner);
        break;
      case 'page':
        drawTitled(
          fileName(item.path ?? '').replace(/\.md$/i, ''),
          previews.get(item.id) ?? '',
          look,
          inner,
        );
        break;
      case 'file':
        drawTitled(fileName(item.path ?? ''), item.path ?? '', look, inner);
        break;
      case 'text':
        drawText(cardLines(item), look, inner, centred);
        break;
      default:
        drawText([{ text: `${item.kind} item`, bold: false, scale: 1 }], look, inner, centred);
    }
  }

  /** A picture, kept whole inside its card as the board keeps it. */
  function drawImage(item: CanvasItem, inner: Box): void {
    const picture = images.get(item.path ?? '');
    if (!picture) {
      pdf.setTextColor(...rgb(palette.muted));
      pdf.setFontSize(pt(TEXT_PX.small));
      pdf.text('Picture not found', ...at(inner.x, inner.y + 12), { baseline: 'middle' });
      return;
    }
    const fit = Math.min(inner.width / picture.width, inner.height / picture.height);
    const w = picture.width * fit;
    const h = picture.height * fit;
    const [x, y] = at(inner.x + (inner.width - w) / 2, inner.y + (inner.height - h) / 2);
    pdf.addImage(picture.data, picture.format, x, y, mm(w), mm(h), undefined, 'FAST');
  }

  /** A card with a name and a few lines under it, as page and file cards show. */
  function drawTitled(title: string, under: string, look: CardLook, inner: Box): void {
    const used = drawText([{ text: title, bold: true, scale: 1 }], look, inner, false);
    if (under === '') return;
    drawText(
      [{ text: under, bold: false, scale: 0.94 }],
      look,
      { ...inner, y: inner.y + used + 4, height: Math.max(4, inner.height - used - 4) },
      false,
      palette.muted,
    );
  }

  /** Lines of text inside a card, wrapped and clipped to it. Gives the height used. */
  function drawText(
    lines: readonly TextLine[],
    look: CardLook,
    inner: Box,
    centred: boolean,
    colour = palette.text,
  ): number {
    if (lines.length === 0) return 0;
    const base = TEXT_PX[look.textSize];
    pdf.setTextColor(...rgb(colour));
    const wrapped: { text: string; bold: boolean; size: number }[] = [];
    for (const line of lines) {
      const size = base * line.scale;
      pdf.setFont('helvetica', line.bold ? 'bold' : 'normal');
      pdf.setFontSize(pt(size));
      if (line.text === '') {
        wrapped.push({ text: '', bold: line.bold, size });
        continue;
      }
      for (const part of pdf.splitTextToSize(line.text, mm(inner.width)) as string[]) {
        wrapped.push({ text: part, bold: line.bold, size });
      }
    }
    // Round shapes hold their words in the middle, as the board does.
    const total = wrapped.reduce((sum, l) => sum + l.size * 1.35, 0);
    let y = centred ? inner.y + Math.max(0, (inner.height - total) / 2) : inner.y;
    let used = 0;
    for (const line of wrapped) {
      const step = line.size * 1.35;
      // Anything past the card's own height is clipped, as it is on screen.
      if (used + step > inner.height) break;
      pdf.setFont('helvetica', line.bold ? 'bold' : 'normal');
      pdf.setFontSize(pt(line.size));
      if (line.text !== '') {
        const x = centred ? inner.x + inner.width / 2 : inner.x;
        pdf.text(line.text, ...at(x, y + line.size * 0.8), {
          baseline: 'alphabetic',
          ...(centred ? { align: 'center' as const } : {}),
        });
      }
      y += step;
      used += step;
    }
    pdf.setFont('helvetica', 'normal');
    return used;
  }

  function drawArrow(link: CanvasLink, from: Box, to: Box): void {
    const look = arrowLook(link);
    const facing = facingSides(from, to);
    const fromSide: Side = asSide(look.fromSide) ?? facing.source;
    const toSide: Side = asSide(look.toSide) ?? facing.target;
    const start = sideAnchor(from, fromSide);
    const end = sideAnchor(to, toSide);
    const colour = arrowColour(look, palette);
    pdf.setDrawColor(...colour);
    pdf.setFillColor(...colour);
    pdf.setLineWidth(mm(STROKE_PX[look.width]));
    pdf.setLineCap(look.line === 'dotted' ? 'round' : 'butt');
    dash(DASH_PX[look.line]);

    const away = Math.max(30, Math.min(220, Math.hypot(end.x - start.x, end.y - start.y) * 0.4));
    const outFrom = sideStep(fromSide);
    const outTo = sideStep(toSide);
    const c1 = { x: start.x + outFrom.x * away, y: start.y + outFrom.y * away };
    const c2 = { x: end.x + outTo.x * away, y: end.y + outTo.y * away };
    const [sx, sy] = at(start.x, start.y);
    if (look.path === 'straight') {
      pdf.line(sx, sy, ...at(end.x, end.y));
    } else if (look.path === 'step' || look.path === 'smooth') {
      const midX = (start.x + end.x) / 2;
      const midY = (start.y + end.y) / 2;
      const corners =
        fromSide === 'left' || fromSide === 'right'
          ? [
              { x: midX, y: start.y },
              { x: midX, y: end.y },
            ]
          : [
              { x: start.x, y: midY },
              { x: end.x, y: midY },
            ];
      let here = start;
      const steps: [number, number][] = [];
      for (const point of [...corners, end]) {
        steps.push([mm(point.x - here.x), mm(point.y - here.y)]);
        here = point;
      }
      pdf.lines(steps, sx, sy, [1, 1], 'S', false);
    } else {
      pdf.lines(
        [
          [
            mm(c1.x - start.x),
            mm(c1.y - start.y),
            mm(c2.x - start.x),
            mm(c2.y - start.y),
            mm(end.x - start.x),
            mm(end.y - start.y),
          ],
        ],
        sx,
        sy,
        [1, 1],
        'S',
        false,
      );
    }
    dash([]);

    // Heads, pointing the way the arrow arrives.
    const head = 9 + STROKE_PX[look.width] * 2;
    if (look.ends === 'end' || look.ends === 'both') {
      drawHead(end, { x: -outTo.x, y: -outTo.y }, head);
    }
    if (look.ends === 'start' || look.ends === 'both') {
      drawHead(start, { x: -outFrom.x, y: -outFrom.y }, head);
    }

    const label = typeof link.label === 'string' ? link.label.trim() : '';
    if (label !== '') {
      const mid =
        look.path === 'straight'
          ? { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
          : {
              // The middle of the curve, where React Flow puts the label too.
              x: (start.x + 3 * c1.x + 3 * c2.x + end.x) / 8,
              y: (start.y + 3 * c1.y + 3 * c2.y + end.y) / 8,
            };
      pdf.setFontSize(pt(TEXT_PX.small));
      const width = pdf.getTextWidth(label);
      const padding = mm(4);
      const [lx, ly] = at(mid.x, mid.y);
      pdf.setFillColor(...WHITE);
      pdf.setDrawColor(...rgb(palette.border));
      pdf.setLineWidth(mm(0.5));
      pdf.roundedRect(
        lx - width / 2 - padding,
        ly - mm(TEXT_PX.small) / 2 - padding / 2,
        width + padding * 2,
        mm(TEXT_PX.small) + padding,
        mm(2),
        mm(2),
        'FD',
      );
      pdf.setTextColor(...rgb(palette.text));
      pdf.text(label, lx, ly, { baseline: 'middle', align: 'center' });
    }
  }

  /** A filled triangle at `point`, pointing along `way`. */
  function drawHead(
    point: { x: number; y: number },
    way: { x: number; y: number },
    size: number,
  ): void {
    const back = { x: point.x - way.x * size, y: point.y - way.y * size };
    const side = { x: -way.y * size * 0.42, y: way.x * size * 0.42 };
    pdf.triangle(
      ...at(point.x, point.y),
      ...at(back.x + side.x, back.y + side.y),
      ...at(back.x - side.x, back.y - side.y),
      'F',
    );
  }
}
