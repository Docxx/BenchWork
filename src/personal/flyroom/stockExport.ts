/**
 * The stock list as a spreadsheet or a PDF, for sharing it outside
 * BenchWork: a lab meeting, a supervisor, or someone keeping the stocks
 * alive. Whatever the list is showing is what comes out, so a filtered
 * list exports filtered.
 */
import type { Stock } from './records';

export interface StockTable {
  headers: string[];
  rows: string[][];
}

/** `8 Dec 2026`, from `2026-12-08`; anything else is left as written. */
function day(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  return new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

const COLUMNS: { header: string; of: (s: Stock) => string }[] = [
  { header: 'Name', of: (s) => s.name },
  { header: 'Genotype', of: (s) => s.genotype },
  { header: 'What it is for', of: (s) => s.role },
  { header: 'Pathway', of: (s) => s.pathway.join(', ') },
  { header: 'Source', of: (s) => s.source },
  { header: 'Stock number', of: (s) => s.number },
  { header: 'Status', of: (s) => s.status },
  { header: 'Also known as', of: (s) => s.aka.join(', ') },
  { header: 'Tags', of: (s) => s.tags.join(', ') },
  { header: 'Established', of: (s) => day(s.established) },
  { header: 'Checked', of: (s) => day(s.checked) },
  { header: 'Notes', of: (s) => s.notes.replace(/\s+/g, ' ').trim() },
];

/** The rows to export, in the order the list shows them. */
export function stockTable(stocks: readonly Stock[]): StockTable {
  return {
    headers: COLUMNS.map((c) => c.header),
    rows: stocks.map((s) => COLUMNS.map((c) => c.of(s))),
  };
}

/** A file name without the characters a file system refuses. */
export function exportName(title: string, today: string): string {
  const safe = title
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${safe === '' ? 'Stocks' : safe} ${today}`;
}

/** The table as an Excel workbook. */
export async function stocksWorkbook(table: StockTable, sheet = 'Stocks'): Promise<Uint8Array> {
  const XLSX = await import('xlsx');
  const book = XLSX.utils.book_new();
  const page = XLSX.utils.aoa_to_sheet([table.headers, ...table.rows]);
  page['!cols'] = table.headers.map((h, i) => ({
    wch: Math.min(
      60,
      Math.max(h.length + 2, ...table.rows.map((r) => (r[i] ?? '').length + 2), 10),
    ),
  }));
  XLSX.utils.book_append_sheet(book, page, sheet.slice(0, 31));
  const out = XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Uint8Array(out);
}

const PAGE_W = 297;
const PAGE_H = 210;
const MARGIN = 12;
const MUTED: [number, number, number] = [110, 110, 110];
const LINE: [number, number, number] = [205, 205, 205];

/** Columns that earn their width on a printed page; the rest stay narrow. */
const WIDE = new Set(['Genotype', 'Notes', 'Name']);

/** The table as a landscape A4 PDF, drawn plainly so it prints well. */
export async function stocksPdf(
  table: StockTable,
  title: string,
  today: string,
): Promise<Uint8Array> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape', compress: false });
  const width = PAGE_W - MARGIN * 2;
  const weights = table.headers.map((h) => (WIDE.has(h) ? 2 : 1));
  const total = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => (width * w) / total);
  const x = (i: number) => MARGIN + widths.slice(0, i).reduce((a, b) => a + b, 0);

  let y = MARGIN;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(20, 20, 20);
  doc.text(title, MARGIN, y + 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...MUTED);
  doc.text(`${String(table.rows.length)} stocks · ${day(today)}`, MARGIN, y + 10.5);
  y += 16;

  const header = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    table.headers.forEach((h, i) => {
      doc.text(h, x(i), y);
    });
    y += 2;
    doc.setDrawColor(...LINE);
    doc.line(MARGIN, y, PAGE_W - MARGIN, y);
    y += 3;
  };
  header();

  doc.setTextColor(20, 20, 20);
  for (const row of table.rows) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    const cells = row.map((cell, i) => doc.splitTextToSize(cell, widths[i] ?? width) as string[]);
    const height = Math.max(...cells.map((c) => c.length)) * 3.1 + 2;
    if (y + height > PAGE_H - MARGIN) {
      doc.addPage();
      y = MARGIN;
      header();
      doc.setTextColor(20, 20, 20);
    }
    cells.forEach((lines, i) => {
      lines.forEach((line, n) => {
        doc.text(line, x(i), y + 2.4 + n * 3.1);
      });
    });
    y += height;
    doc.setDrawColor(...LINE);
    doc.line(MARGIN, y - 1, PAGE_W - MARGIN, y - 1);
  }

  return new Uint8Array(doc.output('arraybuffer'));
}
