/**
 * Narrowing the stock list. Beside the search box and the status, stocks
 * are picked out by what they are (a driver, a UAS responder, a
 * GeneSwitch line) and by what they are kept for. What a line is is read
 * from its genotype and its names, so no field has to be filled in first.
 *
 * Dead stocks leave the list and go to the archive, which keeps the
 * record and the file untouched.
 */
import type { Stock, StockRole } from './records';

/** The kinds a stock can be shown as, in the order the buttons appear. */
export const STOCK_KINDS = ['Gal4', 'GeneSwitch', 'UAS', 'Gal80', 'Reporter', 'Balancer'] as const;
export type StockKind = (typeof STOCK_KINDS)[number];

const BALANCERS =
  /\b(CyO|SM[1-6]|FM[1-7]|TM[1-9][A-Z]?|TM6B|MKRS|Dr\b|In\(2LR\)|SM6a|T\(2;3\)|Binsn?)\b/i;
const REPORTERS = /\b(GFP|YFP|CFP|RFP|mCherry|dsRed|tdTomato|lacZ|luciferase|LUC)\b/i;
const GENESWITCH_WORDS = /(geneswitch|gene-switch|switch2)/i;
// Upper case on purpose: daGS and elav-GS are GeneSwitch, "bugs" is not.
const GENESWITCH_SHORT = /(\bGSG?\d|\bGS\b|\bGS[-\s]|[A-Za-z]{2}GS\b)/;

/** The words a kind is looked for in: genotype, name, other names, tags. */
function words(stock: Stock): string {
  return [stock.name, stock.genotype, stock.aka.join(' '), stock.tags.join(' ')].join(' ');
}

/** What a stock is, read from its genotype and names. A stock can be several. */
export function stockKinds(stock: Stock): StockKind[] {
  const text = words(stock);
  const kinds: StockKind[] = [];
  if (/\bGal4/i.test(text)) kinds.push('Gal4');
  if (GENESWITCH_WORDS.test(text) || GENESWITCH_SHORT.test(text)) kinds.push('GeneSwitch');
  if (/\bUAS\b/i.test(text)) kinds.push('UAS');
  if (/\bGal80/i.test(text)) kinds.push('Gal80');
  if (REPORTERS.test(text) || stock.role === 'Reporter') kinds.push('Reporter');
  if (BALANCERS.test(stock.genotype) || stock.role === 'Balancer') kinds.push('Balancer');
  return kinds;
}

/** A stock out of the working list: kept, findable in the archive. */
export function isArchived(stock: Stock): boolean {
  return stock.status === 'Dead';
}

export interface StockFilter {
  /** Free text, matched against the whole record. */
  query: string;
  /** A status, or `All`. Dead stocks are in the archive, not here. */
  status: string;
  kinds: StockKind[];
  roles: StockRole[];
  tags: string[];
}

export function emptyFilter(): StockFilter {
  return { query: '', status: 'All', kinds: [], roles: [], tags: [] };
}

/** True when anything is narrowing the list. */
export function filtering(filter: StockFilter): boolean {
  return (
    filter.query.trim() !== '' ||
    filter.status !== 'All' ||
    filter.kinds.length > 0 ||
    filter.roles.length > 0 ||
    filter.tags.length > 0
  );
}

/** The text a search looks through. */
function searchable(stock: Stock): string {
  return [
    stock.name,
    stock.aka.join(' '),
    stock.role,
    stock.genotype,
    stock.source,
    stock.number,
    stock.location,
    stock.notes,
    stock.tags.join(' '),
    stock.pathway.join(' '),
  ]
    .join(' ')
    .toLowerCase();
}

/**
 * The stocks to show. Buttons within a group widen the list (a driver or
 * a UAS line); groups narrow it (a driver that is also in quarantine).
 */
export function filterStocks(
  stocks: readonly Stock[],
  filter: StockFilter,
  { archived = false }: { archived?: boolean } = {},
): Stock[] {
  const q = filter.query.trim().toLowerCase();
  return stocks.filter((s) => {
    if (isArchived(s) !== archived) return false;
    if (!archived && filter.status !== 'All' && s.status !== filter.status) return false;
    if (filter.roles.length > 0 && !filter.roles.includes(s.role)) return false;
    if (filter.kinds.length > 0) {
      const kinds = stockKinds(s);
      if (!filter.kinds.some((k) => kinds.includes(k))) return false;
    }
    if (!filter.tags.every((t) => s.tags.includes(t))) return false;
    if (q !== '' && !searchable(s).includes(q)) return false;
    return true;
  });
}
