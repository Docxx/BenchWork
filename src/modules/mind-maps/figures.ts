/**
 * Figures from a paper's PDF for a mind map: those the person already chose
 * in the PDF reader, and new ones cut from a page only once accepted, so a
 * discarded suggestion leaves no pictures behind. The PDF is only read.
 */
import type { ModuleContext } from '@core/api';
import type { PageBox } from './paperToMap';

/** Where chosen figures are saved, as the PDF reader does. */
export const FIGURES_FOLDER = 'attachments/Figures';
/** How wide a page is drawn before a figure is cut from it, in pixels. */
const PAGE_WIDTH = 1400;

export interface KnownFigure {
  path: string;
  page: number;
  text: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Figures already chosen in the PDF reader, from the notes kept beside the PDF. */
export async function knownFigures(ctx: ModuleContext, pdf: string): Promise<KnownFigure[]> {
  let notes: unknown;
  try {
    notes = JSON.parse(await ctx.vault.readText(`${pdf}.annot.json`));
  } catch {
    return [];
  }
  const pages = isRecord(notes) && isRecord(notes['pages']) ? notes['pages'] : {};
  return Object.entries(pages).flatMap(([n, page]) => {
    const highlights =
      isRecord(page) && Array.isArray(page['highlights']) ? page['highlights'] : [];
    return highlights.flatMap((h: unknown) =>
      isRecord(h) && typeof h['figure'] === 'string' && h['figure'] !== ''
        ? [
            {
              path: h['figure'],
              page: Number(n) || 1,
              text: typeof h['text'] === 'string' ? h['text'] : '',
            },
          ]
        : [],
    );
  });
}

/** The part of a page in `box`, as a canvas. */
export async function cutFigure(
  ctx: ModuleContext,
  pdf: string,
  page: number,
  box: PageBox,
): Promise<HTMLCanvasElement> {
  const doc = await ctx.files.openPdf(await ctx.vault.readBytes(pdf));
  try {
    if (page < 1 || page > doc.pages) throw new Error(`The paper has no page ${String(page)}.`);
    const whole = document.createElement('canvas');
    if (!(await doc.render(page, whole, PAGE_WIDTH).done)) throw new Error('Drawing stopped.');
    const cut = document.createElement('canvas');
    cut.width = Math.max(4, Math.round(whole.width * box.w));
    cut.height = Math.max(4, Math.round(whole.height * box.h));
    const pen = cut.getContext('2d');
    if (!pen) throw new Error('Pictures cannot be drawn here.');
    pen.drawImage(
      whole,
      box.x * whole.width,
      box.y * whole.height,
      box.w * whole.width,
      box.h * whole.height,
      0,
      0,
      cut.width,
      cut.height,
    );
    return cut;
  } finally {
    doc.destroy();
  }
}

/** Cuts a figure from its page and saves it as a picture in the vault; gives its path. */
export async function saveFigure(
  ctx: ModuleContext,
  pdf: string,
  page: number,
  box: PageBox,
): Promise<string> {
  const cut = await cutFigure(ctx, pdf, page, box);
  const blob = await new Promise<Blob | null>((resolve) => {
    cut.toBlob(resolve);
  });
  if (!blob) throw new Error('The figure could not be saved.');
  await ctx.vault.ensureDir(FIGURES_FOLDER);
  const path = `${FIGURES_FOLDER}/${crypto.randomUUID()}.png`;
  await ctx.vault.writeBytes(path, new Uint8Array(await blob.arrayBuffer()));
  return path;
}
