/**
 * Strokes as a picture (PNG), drawn as they look on a light page, for
 * sending handwriting to be read. Light ink is drawn dark, so writing done
 * on a dark page still shows on the white picture.
 */
import { inkBounds, type InkStroke } from './inkFile';
import { drawStroke } from './surface';

/** The longest side the picture is drawn at: about what image models read best. */
export const PICTURE_MAX_SIDE = 1568;
/** Room around the writing, in CSS pixels of the drawing. */
const MARGIN = 16;
/** Small writing is drawn larger, up to this many times, so it reads well. */
const MAX_ZOOM = 2;

export interface InkPicture {
  mediaType: 'image/png';
  /** The PNG, base64 encoded, without a `data:` prefix. */
  data: string;
  width: number;
  height: number;
}

/** Where the strokes go on the picture: the part of the drawing shown, and its scale. */
export function pictureFrame(
  strokes: readonly InkStroke[],
  maxSide = PICTURE_MAX_SIDE,
): { x: number; y: number; scale: number; width: number; height: number } | null {
  const bounds = inkBounds(strokes);
  if (!bounds) return null;
  const w = bounds.w + MARGIN * 2;
  const h = bounds.h + MARGIN * 2;
  const scale = Math.min(MAX_ZOOM, maxSide / Math.max(w, h));
  return {
    x: bounds.x - MARGIN,
    y: bounds.y - MARGIN,
    scale,
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

/** The strokes as a PNG on white, or null when there are none. */
export function inkPicture(
  strokes: readonly InkStroke[],
  options: { maxSide?: number } = {},
): InkPicture | null {
  const frame = pictureFrame(strokes, options.maxSide);
  if (!frame) return null;
  const canvas = document.createElement('canvas');
  canvas.width = frame.width;
  canvas.height = frame.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Pictures cannot be drawn here');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, frame.width, frame.height);
  ctx.setTransform(frame.scale, 0, 0, frame.scale, -frame.x * frame.scale, -frame.y * frame.scale);
  // Highlighter first, so writing stays on top, as on the page.
  const ordered = [
    ...strokes.filter((s) => s.tool === 'highlighter'),
    ...strokes.filter((s) => s.tool !== 'highlighter'),
  ];
  for (const stroke of ordered) drawStroke(ctx, stroke, false);
  const url = canvas.toDataURL('image/png');
  const data = url.slice(url.indexOf(',') + 1);
  return { mediaType: 'image/png', data, width: frame.width, height: frame.height };
}
