/**
 * Gathering what a canvas PDF needs from the running app: the theme's
 * colours, the pictures on the board and the first lines of the pages it
 * points at. The drawing itself is in canvasPdf.ts, which knows nothing
 * about the vault or the screen.
 */

import type { ModuleContext } from '@core/api';
import { COLOURS, type Colour } from './canvasStyle';
import { CANVAS_ENDING, type CanvasDoc, type CanvasItem } from './canvasFile';
import { plainText } from './outline';
import { canvasToPdf, DEFAULT_PALETTE, type Palette, type PdfImage } from './canvasPdf';
import type { Box } from './canvasGeometry';

/** The first lines of a page, as a page card shows them. */
export function pagePreview(markdown: string): string {
  const body = markdown.replace(/^---[\s\S]*?\n---[ \t]*\r?\n/, '');
  return body
    .split(/\r?\n/)
    .map((l) => plainText(l.replace(/^#+\s+|^\s*[-*+]\s+/, '')))
    .filter((l) => l !== '')
    .slice(0, 6)
    .join(' · ');
}

/** A theme colour as the browser works it out, so colour mixes come out right. */
function resolved(probe: HTMLElement, token: string, fallback: string): string {
  probe.style.color = `var(${token})`;
  const value = getComputedStyle(probe).color;
  return value === '' ? fallback : value;
}

/** The colours of the theme in use, for a PDF that looks like the board. */
export function readPalette(): Palette {
  if (typeof document === 'undefined') return DEFAULT_PALETTE;
  const probe = document.createElement('span');
  probe.style.display = 'none';
  document.body.appendChild(probe);
  try {
    const section = Object.fromEntries(
      COLOURS.map((c) => [c, resolved(probe, `--section-${c}`, DEFAULT_PALETTE.section[c])]),
    ) as Record<Colour, string>;
    return {
      text: resolved(probe, '--text', DEFAULT_PALETTE.text),
      muted: resolved(probe, '--muted', DEFAULT_PALETTE.muted),
      surface: resolved(probe, '--surface', DEFAULT_PALETTE.surface),
      border: resolved(probe, '--border', DEFAULT_PALETTE.border),
      bg: resolved(probe, '--bg', DEFAULT_PALETTE.bg),
      section,
    };
  } finally {
    probe.remove();
  }
}

const MIME: Record<string, 'PNG' | 'JPEG'> = {
  png: 'PNG',
  jpg: 'JPEG',
  jpeg: 'JPEG',
};

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Draws a picture the PDF cannot hold as it is (WebP, GIF, SVG) as a PNG. */
async function asPng(bytes: Uint8Array, type: string, wanted: number): Promise<PdfImage> {
  const blob = new Blob([new Uint8Array(bytes)], { type });
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => {
        resolve();
      };
      image.onerror = () => {
        reject(new Error('The picture could not be read.'));
      };
      image.src = url;
    });
    // An SVG has no size of its own worth using: draw it at the card's size.
    const naturalWidth = image.naturalWidth || wanted;
    const naturalHeight = image.naturalHeight || wanted;
    const frame = document.createElement('canvas');
    // Twice the card's width, so a drawing still looks sharp on paper.
    const scale = Math.max(1, Math.min(4, (wanted * 2) / naturalWidth));
    frame.width = Math.max(1, Math.round(naturalWidth * scale));
    frame.height = Math.max(1, Math.round(naturalHeight * scale));
    const pen = frame.getContext('2d');
    if (!pen) throw new Error('Pictures cannot be drawn here.');
    pen.drawImage(image, 0, 0, frame.width, frame.height);
    return {
      data: frame.toDataURL('image/png'),
      format: 'PNG',
      width: naturalWidth,
      height: naturalHeight,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The size a PNG or JPEG says it is, without drawing it. */
async function sizeOf(bytes: Uint8Array, type: string): Promise<{ width: number; height: number }> {
  const blob = new Blob([new Uint8Array(bytes)], { type });
  const bitmap = await createImageBitmap(blob);
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return size;
}

/**
 * Every picture the cards point at, by vault path. A picture that cannot be
 * read is left out, and its card then says so in the PDF.
 */
export async function gatherImages(
  ctx: ModuleContext,
  items: readonly CanvasItem[],
): Promise<Map<string, PdfImage>> {
  const images = new Map<string, PdfImage>();
  for (const item of items) {
    const path = item.path ?? '';
    if (item.kind !== 'image' || path === '' || images.has(path)) continue;
    const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
    try {
      const bytes = await ctx.vault.readBytes(path);
      const known = MIME[ext];
      if (known) {
        const size = await sizeOf(bytes, known === 'PNG' ? 'image/png' : 'image/jpeg');
        images.set(path, {
          data: `data:image/${known === 'PNG' ? 'png' : 'jpeg'};base64,${base64(bytes)}`,
          format: known,
          ...size,
        });
      } else {
        images.set(
          path,
          await asPng(bytes, ext === 'svg' ? 'image/svg+xml' : `image/${ext}`, item.width),
        );
      }
    } catch {
      // Left out on purpose: the card says the picture was not found.
    }
  }
  return images;
}

/** The first lines of every page on the board, by card id. */
export async function gatherPreviews(
  ctx: ModuleContext,
  items: readonly CanvasItem[],
): Promise<Map<string, string>> {
  const previews = new Map<string, string>();
  for (const item of items) {
    if (item.kind !== 'page') continue;
    if (typeof item['excerpt'] === 'string') {
      previews.set(item.id, item['excerpt']);
      continue;
    }
    try {
      previews.set(item.id, pagePreview(await ctx.vault.readText(item.path ?? '')));
    } catch {
      previews.set(item.id, 'This page could not be found.');
    }
  }
  return previews;
}

/** `Cell signalling map` from `Notes/Cell signalling map.canvas.json`. */
export function canvasName(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name.toLowerCase().endsWith(CANVAS_ENDING)
    ? name.slice(0, -CANVAS_ENDING.length)
    : name.replace(/\.[^.]+$/, '');
}

/**
 * Writes the canvas, or the part of it in `region`, as a PDF beside the
 * canvas file. Gives the vault path it was saved at.
 */
export async function exportCanvasPdf(
  ctx: ModuleContext,
  path: string,
  doc: CanvasDoc,
  region: Box,
  options: { suffix?: string; background?: string | null } = {},
): Promise<string> {
  const bytes = await canvasToPdf(doc, {
    region,
    palette: readPalette(),
    background: options.background ?? null,
    images: await gatherImages(ctx, doc.items),
    previews: await gatherPreviews(ctx, doc.items),
  });
  const folder = path.slice(0, Math.max(0, path.lastIndexOf('/')));
  const base = canvasName(path) + (options.suffix ?? '');
  const name = await ctx.vault.freeName(folder, base, '.pdf');
  const target = folder === '' ? name : `${folder}/${name}`;
  await ctx.vault.writeBytes(target, bytes);
  return target;
}
