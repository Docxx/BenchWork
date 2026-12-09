// @vitest-environment node
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { readStock } from './records';
import { exportName, stocksPdf, stockTable, stocksWorkbook } from './stockExport';

const STOCKS = [
  readStock('Fly room/Stocks/daGS.flystock.yaml', {
    genotype: '+ ; + ; daGS ; +',
    role: 'Driver',
    source: 'Veronique Monnier Lab',
    status: 'Healthy',
    established: '2026-11-02',
    notes: 'Fed RU486\n400 µg/ml',
  }),
  readStock('Fly room/Stocks/BL 55706.flystock.yaml', {
    genotype: 'y w ; DptA-mCherry ; + ; +',
    source: 'Bloomington',
    number: '55706',
    status: 'Quarantine',
    tags: ['Immunity', 'Reporter'],
  }),
];

describe('stockTable', () => {
  it('has one row per stock, in the order given, with dates people read', () => {
    const table = stockTable(STOCKS);
    expect(table.headers.slice(0, 3)).toEqual(['Name', 'Genotype', 'What it is for']);
    expect(table.rows).toHaveLength(2);
    const row = (i: number, header: string) =>
      table.rows[i]?.[table.headers.indexOf(header)] ?? null;
    expect(row(0, 'Name')).toBe('daGS');
    expect(row(0, 'Established')).toBe('2 Nov 2026');
    expect(row(0, 'Notes')).toBe('Fed RU486 400 µg/ml');
    expect(row(1, 'Stock number')).toBe('55706');
    expect(row(1, 'Tags')).toBe('Immunity, Reporter');
  });

  it('leaves out where the vials are and when they are next flipped', () => {
    const { headers } = stockTable(STOCKS);
    expect(headers).not.toContain('Where');
    expect(headers).not.toContain('Next flip');
  });
});

describe('exportName', () => {
  it('drops characters a file name cannot hold', () => {
    expect(exportName('Fly stocks: drivers/UAS', '2026-12-09')).toBe(
      'Fly stocks drivers UAS 2026-12-09',
    );
    expect(exportName('  ', '2026-12-09')).toBe('Stocks 2026-12-09');
  });
});

describe('stocksWorkbook', () => {
  it('writes an Excel file that reads back with the same rows', async () => {
    const bytes = await stocksWorkbook(stockTable(STOCKS));
    const book = XLSX.read(bytes, { type: 'array' });
    expect(book.SheetNames).toEqual(['Stocks']);
    const rows = XLSX.utils.sheet_to_json<string[]>(book.Sheets['Stocks'] ?? {}, { header: 1 });
    expect(rows[0]?.[0]).toBe('Name');
    expect(rows[2]?.[0]).toBe('BL 55706');
    expect(rows[2]?.[1]).toBe('y w ; DptA-mCherry ; + ; +');
  });
});

describe('stocksPdf', () => {
  it('makes a PDF holding the title and every stock', async () => {
    const bytes = await stocksPdf(stockTable(STOCKS), 'Fly stocks', '2026-12-09');
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text.startsWith('%PDF')).toBe(true);
    expect(text).toContain('Fly stocks');
    expect(text).toContain('daGS');
    expect(text).toContain('DptA-mCherry');
  });

  it('runs onto more pages when the list is long', async () => {
    const many = Array.from({ length: 40 }, () => STOCKS).flat();
    const bytes = await stocksPdf(stockTable(many), 'Fly stocks', '2026-12-09');
    const pages = new TextDecoder('latin1').decode(bytes).match(/\/Type \/Page\b/g) ?? [];
    expect(pages.length).toBeGreaterThan(1);
  });
});
