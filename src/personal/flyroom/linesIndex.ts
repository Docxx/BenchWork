/**
 * The fly lines index, built from the stock records rather than written
 * beside them.
 *
 * A hand-written index of lines goes out of date the moment a stock changes,
 * and then the same fact lives in two places with no way to tell which is
 * right. So the index is rendered from the records, and the same tables can
 * be read back from a page that was written by hand, to say where the two
 * disagree.
 *
 * Anything below the end marker is the person's own writing and is kept as
 * it is.
 */
import type { ModuleContext } from '@core/api';
import type { Stock, StockRole } from './records';
import { STOCK_ROLES } from './records';

export const INDEX_PAGE = 'Fly room/Fly lines.md';
const START = '<!-- fly lines: from the stock records -->';
const END = '<!-- fly lines: end -->';

/** The order the headings appear in, and the heading each role is under. */
const SECTIONS: { role: StockRole; heading: string }[] = [
  { role: 'Driver', heading: 'Drivers' },
  { role: 'Reporter', heading: 'Reporters' },
  { role: 'Effector', heading: 'Effectors' },
  { role: 'Mutant', heading: 'Mutants' },
  { role: 'Control', heading: 'Controls' },
  { role: 'Balancer', heading: 'Balancers' },
  { role: 'Other', heading: 'Not sorted yet' },
];

/** Words a heading uses for each role, besides the role's own name. */
const HEADING_WORDS: { role: StockRole; pattern: RegExp }[] = [
  { role: 'Driver', pattern: /\bdrivers?\b|\bgal4\b/ },
  { role: 'Reporter', pattern: /\breporters?\b/ },
  { role: 'Effector', pattern: /\beffectors?\b/ },
  { role: 'Mutant', pattern: /\bmutants?\b|\bknock[ -]?outs?\b|\bnulls?\b/ },
  { role: 'Control', pattern: /\bcontrols?\b|\bwild[ -]?types?\b/ },
  { role: 'Balancer', pattern: /\bbalancers?\b/ },
];

/**
 * The role a heading names, however it is capitalised. Null when it names
 * none, and null when it names more than one, as "Reporters / Effectors"
 * does: a heading covering two roles says nothing about which one a line in
 * it has, and a check must not read a disagreement into it.
 */
export function roleOfHeading(heading: string): StockRole | null {
  const h = heading.trim().toLowerCase();
  const exact = SECTIONS.find((s) => s.heading.toLowerCase() === h || s.role.toLowerCase() === h);
  if (exact) return exact.role;
  const named = HEADING_WORDS.filter((w) => w.pattern.test(h));
  return named.length === 1 ? (named[0]?.role ?? null) : null;
}

/** A cell's text, with the pipes and newlines a table cannot hold taken out. */
function cell(value: string): string {
  const text = value
    .replace(/\s*\|\s*/g, ' / ')
    .replace(/\s+/g, ' ')
    .trim();
  return text === '' ? '—' : text;
}

function row(values: readonly string[]): string {
  return `| ${values.map(cell).join(' | ')} |`;
}

/** The chromosomes a stock has something of its own on, such as `X, 2`. */
export function onChromosomes(genotype: string): string {
  const parts = genotype.split(';').map((p) => p.trim());
  const names = ['X', '2', '3', '4'];
  const on: string[] = [];
  parts.slice(0, 4).forEach((part, i) => {
    const bare = part.replace(/[+\s]/g, '');
    if (bare !== '' && names[i] !== undefined) on.push(names[i]);
  });
  return on.join(', ');
}

/** One line of the index: what the tables say about a stock. */
export interface IndexClaim {
  /** The stock's name, as the row names it. */
  line: string;
  /** The role its heading names, or null when the heading names none or several. */
  role: StockRole | null;
  pathway: string[];
  induction: string;
  readout: string;
}

function claimOf(stock: Stock): IndexClaim {
  return {
    line: stock.name,
    role: stock.role,
    pathway: stock.pathway,
    induction: stock.induction,
    readout: stock.readout,
  };
}

/** What the records say, one claim per stock, for comparing with a page. */
export function claims(stocks: readonly Stock[]): IndexClaim[] {
  return stocks.map(claimOf);
}

/**
 * The index as Markdown: a table per role, and only the columns that role
 * needs. Dead stocks are listed last under their own heading, so a line
 * that has been lost is not quietly missing.
 */
export function indexMarkdown(stocks: readonly Stock[], day: string): string {
  const alive = stocks.filter((s) => s.status !== 'Dead');
  const gone = stocks.filter((s) => s.status === 'Dead');
  const out: string[] = [
    '---',
    'title: Fly lines',
    'tags: ["#index"]',
    '---',
    '',
    '# Fly lines',
    '',
    START,
    '',
    `Every line in Fly room, from its stock record. Built on ${day}; edit a stock, not this page.`,
    '',
  ];
  for (const { role, heading } of SECTIONS) {
    const here = alive.filter((s) => s.role === role);
    if (here.length === 0) continue;
    const showInduction = here.some((s) => s.induction !== '');
    const showReadout = here.some((s) => s.readout !== '');
    const showPathway = here.some((s) => s.pathway.length > 0);
    const head = ['Line', 'Genotype', 'On', 'Vials', 'Where'];
    if (showPathway) head.splice(3, 0, 'Pathway');
    if (showInduction) head.splice(showPathway ? 4 : 3, 0, 'Induction');
    if (showReadout) head.push('Readout');
    out.push(`## ${heading}`, '', row(head), row(head.map(() => '---')));
    for (const s of here) {
      const values = [
        `[[${s.name}]]`,
        s.genotype,
        onChromosomes(s.genotype),
        s.vials === null ? '' : String(s.vials),
        s.location,
      ];
      if (showPathway) values.splice(3, 0, s.pathway.join(', '));
      if (showInduction) values.splice(showPathway ? 4 : 3, 0, s.induction);
      if (showReadout) values.push(s.readout);
      out.push(row(values));
    }
    out.push('');
  }
  if (gone.length > 0) {
    const head = ['Line', 'Genotype', 'Established'];
    out.push('## Lost', '', row(head), row(head.map(() => '---')));
    for (const s of gone) out.push(row([`[[${s.name}]]`, s.genotype, s.established]));
    out.push('');
  }
  if (alive.length === 0 && gone.length === 0) out.push('No stocks yet.', '');
  out.push(END, '');
  return out.join('\n');
}

/**
 * The index written into a page that is already there, keeping everything
 * below the end marker, and everything above the start marker, as it is. A
 * page with no markers is left alone and null comes back, so nothing a
 * person wrote is ever replaced without being asked.
 */
export function replaceIndex(page: string, built: string): string | null {
  const from = page.indexOf(START);
  const to = page.indexOf(END);
  if (from < 0 || to < from) return null;
  const inner = built.slice(built.indexOf(START), built.indexOf(END) + END.length);
  return `${page.slice(0, from)}${inner}${page.slice(to + END.length)}`;
}

/** Whether a page holds a generated index, and so can be written again. */
export function hasIndex(page: string): boolean {
  return page.includes(START) && page.includes(END);
}

/** A heading that names any role at all, however many. */
const ROLE_HEADING =
  /\bdrivers?\b|\bgal4\b|\breporters?\b|\beffectors?\b|\bmutants?\b|\bknock[ -]?outs?\b|\bnulls?\b|\bcontrols?\b|\bwild[ -]?types?\b|\bbalancers?\b|\bnot sorted\b|\blost\b/i;

/** A cell's plain text: links unwrapped, bold taken off, an em dash as empty. */
function plain(value: string): string {
  const text = value
    .replace(/\[\[([^[\]|]+)(?:\|[^[\]]*)?\]\]/g, '$1')
    .replace(/\*+/g, '')
    .replace(/`/g, '')
    .trim();
  return text === '—' || text === '-' || text === 'n/a' ? '' : text;
}

/**
 * The line a row is about, from its first cell. People bold the name and
 * put the long form beside it, as in `**OreR** (Oregon-R)`, so the bold
 * part is the name when there is one. Without bold the whole cell is the
 * name, because a name can have brackets of its own, as
 * `GeneSwitch-Gal4 (GSG2326)` does.
 */
export function lineName(cell: string): string {
  const bold = /\*\*([^*]+)\*\*/.exec(cell);
  return plain(bold?.[1] ?? cell);
}

/**
 * The claims a page's tables make, whoever wrote it. Every pipe table under
 * a heading that names a role is read, and a column is understood by its
 * own heading, so a hand-written index with its own columns still answers.
 * The first column is taken as the line's name.
 */
export function readIndexClaims(page: string): IndexClaim[] {
  const found: IndexClaim[] = [];
  let role: StockRole | null = null;
  let aboutLines = false;
  let columns: string[] | null = null;
  for (const raw of page.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) {
      role = roleOfHeading(heading[1] ?? '');
      aboutLines = ROLE_HEADING.test(heading[1] ?? '');
      columns = null;
      continue;
    }
    if (!line.startsWith('|')) {
      columns = null;
      continue;
    }
    const cells = line
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((c) => c.trim());
    if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
    if (columns === null) {
      columns = cells.map((c) => plain(c).toLowerCase());
      continue;
    }
    // A table is about lines when its heading names a role, or when its own
    // first column does. Any other table on the page is left alone.
    const firstColumn = columns[0] ?? '';
    if (!aboutLines && !/^(line|stock|name|genotype)/.test(firstColumn)) continue;
    const at = (...names: string[]) => {
      const i = columns?.findIndex((c) => names.some((n) => c.includes(n))) ?? -1;
      return i < 0 ? '' : plain(cells[i] ?? '');
    };
    const name = lineName(cells[0] ?? '');
    if (name === '') continue;
    found.push({
      line: name,
      role,
      pathway: at('pathway', 'signal')
        .split(/[;,/]/)
        .map((p) => p.trim())
        .filter((p) => p !== ''),
      induction: at('induction', 'induced', 'switch'),
      readout: at('readout', 'reporter', 'seen'),
    });
  }
  return found;
}

/** What writing the index page did. */
export interface IndexWrite {
  path: string;
  /** `made` the page, `updated` between its markers, or `refused` to touch it. */
  did: 'made' | 'updated' | 'refused';
}

/**
 * Writes the index page from the stocks. A page already there is updated
 * only between its markers, so anything written below them is kept; a page
 * with no markers at all was written by hand and is refused, never
 * replaced.
 */
export async function writeIndexPage(
  ctx: ModuleContext,
  stocks: readonly Stock[],
  day: string,
  path: string = INDEX_PAGE,
): Promise<IndexWrite> {
  const built = indexMarkdown(stocks, day);
  if (await ctx.vault.exists(path)) {
    const page = await ctx.vault.readText(path);
    const next = replaceIndex(page, built);
    if (next === null) return { path, did: 'refused' };
    await ctx.vault.keepSnapshot(path);
    await ctx.vault.writeText(path, next);
    return { path, did: 'updated' };
  }
  const folder = path.split('/').slice(0, -1).join('/');
  if (folder !== '') await ctx.vault.ensureDir(folder);
  await ctx.vault.createNew(path, built);
  return { path, did: 'made' };
}

/** The roles, for a picker, in the order the index puts them. */
export const ROLES_IN_ORDER: readonly StockRole[] = SECTIONS.map((s) => s.role).filter((r) =>
  STOCK_ROLES.includes(r),
);
