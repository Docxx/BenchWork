import bwip from 'bwip-js/browser';
import { labelFontFamily } from './fontOptions';
import '@fontsource-variable/inter';
import '@fontsource-variable/inter/wght-italic.css';
import '@fontsource-variable/source-serif-4';
import '@fontsource-variable/source-serif-4/wght-italic.css';
import './fonts.css';
import { fitText } from './fitText';
import { drawQr } from './qr';
import { feedSize, labelText, missingFields, type LabelDesign, type LabelRow } from './model';
export const LABEL_DPI = 203;
const dots = (mm: number, dpi = LABEL_DPI) => Math.round((mm * dpi) / 25.4);
function canvas(width: number, height: number, dpi = LABEL_DPI) {
  const c = document.createElement('canvas');
  c.width = dots(width, dpi);
  c.height = dots(height, dpi);
  return c;
}
async function picture(source: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = source;
  await img.decode();
  return img;
}
export async function renderLabel(
  d: LabelDesign,
  row: LabelRow,
  sequence: number,
  offset = false,
  quality = 1,
): Promise<HTMLCanvasElement> {
  const dpi = LABEL_DPI * Math.max(1, Math.min(4, quality));
  const c = canvas(d.width, d.height, dpi),
    ctx = c.getContext('2d');
  if (!ctx) throw new Error('Label drawing is unavailable.');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.scale(dpi / 25.4, dpi / 25.4);
  if (offset) ctx.translate(d.offsetX, d.offsetY);
  for (const e of d.elements) {
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.rotate((e.rotation * Math.PI) / 180);
    ctx.beginPath();
    ctx.rect(0, 0, e.width, e.height);
    ctx.clip();
    ctx.fillStyle = 'black';
    ctx.strokeStyle = 'black';
    ctx.lineWidth = 0.2;
    const text = labelText(e.text, row, sequence);
    const missing = ['text', 'qr', 'barcode'].includes(e.kind) ? missingFields(e.text, row) : [];
    if (missing.length > 0)
      throw new Error(
        `Fill the ${missing.map((k) => `{${k}}`).join(', ')} field${missing.length > 1 ? 's' : ''} before printing.`,
      );
    if (e.kind === 'text') {
      const fontAt = (size: number) =>
        `${e.italic ? 'italic ' : ''}${e.bold ? 'bold ' : ''}${String(size)}px ${labelFontFamily(e.font)}`;
      await document.fonts.load(fontAt(e.size), text || 'Aa');
      const spacing = e.lineSpacing ?? 1.2;
      // Shrink to fit: wrap and make smaller until every word is on the label.
      const { size, lines } = e.fit
        ? fitText(text, e, e.size, spacing, (s, at) => {
            ctx.font = fontAt(at);
            return ctx.measureText(s).width;
          })
        : { size: e.size, lines: text.split('\n') };
      ctx.font = fontAt(size);
      ctx.textBaseline = 'top';
      ctx.textAlign = e.align;
      const x = e.align === 'center' ? e.width / 2 : e.align === 'right' ? e.width : 0;
      // Fitted text sits in the middle of its box, top to bottom.
      const top = e.fit
        ? Math.max(0, (e.height - ((lines.length - 1) * size * spacing + size)) / 2)
        : 0;
      lines.forEach((line, i) => {
        const y = top + i * size * spacing;
        ctx.fillText(line, x, y, e.width);
        if (e.underline) {
          const width = Math.min(ctx.measureText(line).width, e.width);
          const left = e.align === 'center' ? x - width / 2 : e.align === 'right' ? x - width : x;
          ctx.lineWidth = Math.max(0.1, size / 18);
          ctx.beginPath();
          ctx.moveTo(left, y + size);
          ctx.lineTo(left + width, y + size);
          ctx.stroke();
        }
      });
    } else if (e.kind === 'box') {
      ctx.strokeRect(0.1, 0.1, e.width - 0.2, e.height - 0.2);
    } else if (e.kind === 'line') {
      ctx.beginPath();
      ctx.moveTo(0, 0.1);
      ctx.lineTo(e.width, 0.1);
      ctx.stroke();
    } else if (e.kind === 'image' && e.image) {
      const img = await picture(e.image);
      const scale = Math.min(e.width / img.width, e.height / img.height);
      ctx.drawImage(img, 0, 0, img.width * scale, img.height * scale);
    } else if (e.kind === 'qr' || e.kind === 'barcode') {
      if (!text)
        throw new Error(
          `Fill the data fields for ${e.kind === 'qr' ? 'the QR code' : 'the barcode'} before printing.`,
        );
      if (e.kind === 'qr') {
        drawQr(ctx, text, Math.min(e.width, e.height), LABEL_DPI);
      } else {
        const code = document.createElement('canvas');
        bwip.toCanvas(code, {
          bcid: 'code128',
          text,
          scale: 3,
          paddingwidth: 10,
          paddingheight: 2,
        });
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(code, 0, 0, e.width, e.height);
      }
    }
    ctx.restore();
  }
  return c;
}
/** Each physical feed is one acknowledged print page. Blank spare labels stay white. */
export async function renderFeed(
  d: LabelDesign,
  rows: readonly LabelRow[],
  start: number,
): Promise<HTMLCanvasElement> {
  const size = feedSize(d),
    c = canvas(size.width, size.height),
    ctx = c.getContext('2d');
  if (!ctx) throw new Error('Label drawing is unavailable.');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const label = await renderLabel(d, row, start + i, true);
    ctx.drawImage(
      label,
      dots(d.layout === 'across' ? i * (d.width + d.gap) : 0),
      dots(d.layout === 'stacked' ? i * (d.height + d.gap) : 0),
    );
  }
  const data = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < data.data.length; i += 4) {
    const gray =
      (data.data[i] ?? 255) * 0.299 +
      (data.data[i + 1] ?? 255) * 0.587 +
      (data.data[i + 2] ?? 255) * 0.114;
    const v = gray < d.threshold ? 0 : 255;
    data.data[i] = v;
    data.data[i + 1] = v;
    data.data[i + 2] = v;
    data.data[i + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);
  return c;
}
