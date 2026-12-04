/**
 * Checking the stock records, when asked.
 *
 * Nothing here runs on its own and nothing here writes. Each check reads
 * the records and says what it found, where each fact lives, and what would
 * put it right. A fix is offered only for the mechanical things — a vial
 * count, a flip date, when the record was last checked. Genotypes, pathways
 * and plans are reported, never changed, because only the person knows
 * which of two places is the right one.
 *
 * The checks are aimed at two questions. Does the same fact live in more
 * than one place, and do those places agree? And could somebody else keep
 * these stocks alive from the records alone?
 */
import type { Cross } from './records';
import type { SavedLine } from './lines';
import type { Stock } from './records';
import { linkName } from './records';
import { readIndexClaims, type IndexClaim } from './linesIndex';
import { addDays } from './schedule';

/** How much a finding matters. */
export const SEVERITIES = ['problem', 'check', 'missing'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const SEVERITY_LABELS: Record<Severity, string> = {
  problem: 'Wrong or contradictory',
  check: 'Worth checking',
  missing: 'Missing',
};

/** A file a fact lives in. */
export interface Place {
  path: string;
  name: string;
}

/** A change the person can apply from the check, or a file to open. */
export type Fix =
  | { kind: 'set'; path: string; changes: Record<string, unknown>; label: string }
  | { kind: 'open'; path: string; label: string };

export interface Finding {
  /** Stable for the same fact, so a list can be compared between runs. */
  id: string;
  severity: Severity;
  /** What kind of thing it is, for grouping and for tests. */
  kind: string;
  title: string;
  detail: string;
  /** Every file this fact lives in, the stock first. */
  where: Place[];
  fix: Fix | null;
}

export interface CheckInput {
  stocks: readonly Stock[];
  crosses: readonly Cross[];
  lines: readonly SavedLine[];
  /** Pages that may name stocks, such as a hand-written lines index. */
  pages?: readonly { path: string; title: string; text: string }[];
  /** Today, `YYYY-MM-DD`. */
  day: string;
  /** A record unchecked for longer than this is worth checking again. Default 180. */
  staleDays?: number;
}

const place = (stock: Stock): Place => ({ path: stock.path, name: stock.name });

/**
 * The names a written line could mean: what it says, and what it says
 * without a bracketed aside, so `Drs-GFP (Drosomycin-GFP)` finds the stock
 * named `Drs-GFP`.
 */
export function meanings(name: string): string[] {
  const text = linkName(name).trim();
  const shorter = text.replace(/\s*\([^)]*\)\s*$/, '').trim();
  return shorter === text || shorter === '' ? [text] : [text, shorter];
}

/** A name as it compares: case, spaces and punctuation set aside. */
export function key(name: string): string {
  return name
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[^a-z0-9+]/g, '');
}

/** A genotype as it compares: spacing and `+` padding set aside. */
function genotypeKey(genotype: string): string {
  return genotype
    .split(';')
    .map((p) => p.replace(/\s+/g, ''))
    .filter((p) => p !== '' && p !== '+')
    .join(';')
    .toLowerCase();
}

/** Every name a stock answers to: its own, and the ones it also goes by. */
export function names(stock: Stock): string[] {
  return [stock.name, ...stock.aka];
}

/** The stocks by every name they answer to. */
export function byName(stocks: readonly Stock[]): Map<string, Stock> {
  const map = new Map<string, Stock>();
  for (const s of stocks) for (const n of names(s)) map.set(key(n), s);
  return map;
}

// ---- Two places for one fact ----

/**
 * Stocks that look like the same line entered twice: the same stock centre
 * number, the same FlyBase ID, or the same genotype under two names.
 */
export function duplicates(stocks: readonly Stock[]): Finding[] {
  const found: Finding[] = [];
  const seen = new Set<string>();
  const group = (kind: string, what: (s: Stock) => string, describe: (value: string) => string) => {
    const buckets = new Map<string, Stock[]>();
    for (const s of stocks) {
      const value = what(s);
      if (value === '') continue;
      buckets.set(value, [...(buckets.get(value) ?? []), s]);
    }
    for (const [value, group_] of buckets) {
      if (group_.length < 2) continue;
      const id = `duplicate:${group_
        .map((s) => s.path)
        .sort()
        .join('|')}`;
      if (seen.has(id)) continue;
      seen.add(id);
      found.push({
        id,
        severity: 'problem',
        kind,
        title: `${String(group_.length)} stocks for ${describe(value)}`,
        detail: `${group_
          .map((s) => s.name)
          .join(
            ' and ',
          )} look like the same line. Keep one and add the other name to "Also known as", so a note naming either still finds it.`,
        where: group_.map(place),
        fix: null,
      });
    }
  };
  group(
    'duplicateNumber',
    (s) => (s.number === '' ? '' : `${s.source.toLowerCase().trim()}|${s.number.trim()}`),
    (value) => {
      const [source, number] = value.split('|');
      return `${source === '' ? 'stock number' : (source ?? '')} ${number ?? ''}`.trim();
    },
  );
  group(
    'duplicateFlybase',
    (s) => s.flybase.trim(),
    (value) => value,
  );
  group(
    'duplicateGenotype',
    (s) => genotypeKey(s.genotype),
    (value) => `the genotype ${value}`,
  );
  return found;
}

/**
 * A line named somewhere in the vault with no stock record: in a lines
 * index, a line plan or a cross. Either the stock is missing or the name has
 * drifted, and both are worth knowing.
 */
export function namedWithoutRecord(input: CheckInput): Finding[] {
  const known = byName(input.stocks);
  const found = new Map<string, Finding>();
  const want = (name: string, where: Place, what: string) => {
    const options = meanings(name);
    const bare = options[0] ?? '';
    if (bare === '' || bare === '+' || options.some((o) => known.has(key(o)))) return;
    const id = `noRecord:${key(bare)}`;
    const already = found.get(id);
    if (already) {
      if (!already.where.some((w) => w.path === where.path)) already.where.push(where);
      return;
    }
    found.set(id, {
      id,
      severity: 'problem',
      kind: 'noRecord',
      title: `No stock record for ${bare}`,
      detail: `${what} names ${bare}, but there is no stock for it. Add the stock, or add ${bare} to an existing stock's "Also known as".`,
      where: [where],
      fix: null,
    });
  };
  for (const page of input.pages ?? []) {
    const where = { path: page.path, name: page.title };
    for (const claim of readIndexClaims(page.text)) want(claim.line, where, page.title);
  }
  for (const line of input.lines) {
    if (line.template) continue;
    const where = { path: line.path, name: line.name };
    for (const step of line.steps) {
      if (step.done) continue;
      for (const c of step.collections) {
        for (const part of c.source.split(/[×x]/)) want(part, where, `The line plan ${line.name}`);
      }
    }
  }
  for (const cross of input.crosses) {
    if (cross.status === 'Done' || cross.status === 'Failed') continue;
    const where = { path: cross.path, name: cross.name };
    want(cross.mother, where, `The cross ${cross.name}`);
    want(cross.father, where, `The cross ${cross.name}`);
  }
  return [...found.values()];
}

/** A claim in a page that the stock record contradicts. */
export function pagesDisagree(input: CheckInput): Finding[] {
  const known = byName(input.stocks);
  const found: Finding[] = [];
  const differs = (a: string, b: string) =>
    a !== '' &&
    b !== '' &&
    key(a) !== key(b) &&
    !key(a).includes(key(b)) &&
    !key(b).includes(key(a));
  for (const page of input.pages ?? []) {
    for (const claim of readIndexClaims(page.text)) {
      const stock = meanings(claim.line)
        .map((o) => known.get(key(o)))
        .find((s) => s !== undefined);
      if (!stock) continue;
      const where = [place(stock), { path: page.path, name: page.title }];
      const say = (field: string, onPage: string, onRecord: string) => {
        found.push({
          id: `disagrees:${stock.path}:${field}`,
          severity: 'problem',
          kind: 'disagrees',
          title: `${stock.name}: ${field} says two different things`,
          detail: `${page.title} says "${onPage}". The stock record says "${onRecord}". One of them is wrong, and the index should come from the record.`,
          where,
          fix: null,
        });
      };
      if (claim.pathway.length > 0 && stock.pathway.length > 0) {
        const onPage = claim.pathway.join(', ');
        const onRecord = stock.pathway.join(', ');
        if (differs(onPage, onRecord)) say('pathway', onPage, onRecord);
      }
      if (differs(claim.induction, stock.induction)) {
        say('induction', claim.induction, stock.induction);
      }
      if (differs(claim.readout, stock.readout)) say('readout', claim.readout, stock.readout);
      if (
        claim.role !== null &&
        claim.role !== 'Other' &&
        stock.role !== 'Other' &&
        claim.role !== stock.role
      ) {
        say('what it is for', claim.role, stock.role);
      }
    }
  }
  return found;
}

/** A sentence in the notes, for quoting back. */
function sentence(notes: string, pattern: RegExp): string {
  for (const part of notes.split(/(?<=\.)\s+/)) {
    if (pattern.test(part)) return part.trim().replace(/\s+/g, ' ').slice(0, 160);
  }
  return notes.trim().replace(/\s+/g, ' ').slice(0, 160);
}

/**
 * A fact stated in the notes that has a field of its own. Prose cannot be
 * read by the cross planner or the scheme designer, so a chromosome or a
 * marker named only in the notes is a fact the app cannot use and nothing
 * can check.
 */
export function factsInProse(stocks: readonly Stock[]): Finding[] {
  const found: Finding[] = [];
  const rules: {
    kind: string;
    field: string;
    pattern: RegExp;
    empty: (s: Stock) => boolean;
    why: string;
  }[] = [
    {
      kind: 'proseMarks',
      field: 'Transgenes show',
      pattern: /\bw\[?\+m[CW]|\bGFP\b|\bmCherry\b|\blacZ\b|\bRFP\b|\bDsRed\b/,
      empty: (s) => s.marks.length === 0,
      why: 'Until it is in the field, the scheme designer treats the transgene as invisible and cannot warn you that two lines carry the same marker.',
    },
    {
      kind: 'proseInduction',
      field: 'Induction',
      pattern: /RU486|mifepristone|GeneSwitch|Gal80ts|temperature shift|29 ?°?C/i,
      empty: (s) => s.induction === '',
      why: 'How a line is switched on belongs beside the line, not only in an index page.',
    },
    {
      kind: 'prosePathway',
      field: 'Pathway',
      pattern: /\bToll\b|\bImd\b|\bIMD\b|JAK-?STAT|NF-?κB|NF-?kB/,
      empty: (s) => s.pathway.length === 0,
      why: 'The pathway is the fact that was wrong in the hand-written index, so it needs one home.',
    },
  ];
  for (const stock of stocks) {
    if (stock.notes === '') continue;
    for (const rule of rules) {
      if (!rule.pattern.test(stock.notes) || !rule.empty(stock)) continue;
      found.push({
        id: `prose:${stock.path}:${rule.kind}`,
        severity: 'missing',
        kind: rule.kind,
        title: `${stock.name}: ${rule.field} is only in the notes`,
        detail: `The notes say "${sentence(stock.notes, rule.pattern)}" but ${rule.field} is empty. ${rule.why}`,
        where: [place(stock)],
        fix: { kind: 'open', path: stock.path, label: 'Open the stock' },
      });
    }
  }
  return found;
}

/** Notes that say a fact was assumed rather than checked. */
export function assumedFacts(stocks: readonly Stock[]): Finding[] {
  const pattern = /\bassum\w+|\bverify\b|\bpossibly\b|\bprobably\b|\bmay be\b|\bnot sure\b/i;
  return stocks
    .filter((s) => s.assumed.length === 0 && pattern.test(s.notes))
    .map((stock) => ({
      id: `assumed:${stock.path}`,
      severity: 'check',
      kind: 'assumed',
      title: `${stock.name}: something is assumed, not checked`,
      detail: `The notes say "${sentence(stock.notes, pattern)}". Name what is unconfirmed in "Taken on trust" so the app can flag it wherever this stock is used, instead of it being buried in prose.`,
      where: [place(stock)],
      fix: { kind: 'open', path: stock.path, label: 'Open the stock' },
    }));
}

/** Notes left behind by an import, rather than written by a person. */
export function importLeftovers(stocks: readonly Stock[]): Finding[] {
  const pattern =
    /malformed|truncated|input string|may indicate a|placeholder|lorem ipsum|undefined|\bN\/A\b/i;
  return stocks
    .filter((s) => pattern.test(s.notes))
    .map((stock) => ({
      id: `leftover:${stock.path}`,
      severity: 'check',
      kind: 'leftover',
      title: `${stock.name}: the notes carry an import leftover`,
      detail: `"${sentence(stock.notes, pattern)}" reads as something an import left behind rather than a fact about the line. Worth deleting so the notes can be trusted.`,
      where: [place(stock)],
      fix: { kind: 'open', path: stock.path, label: 'Open the stock' },
    }));
}

/** The highest stock number each centre has issued, well above their current top. */
const CENTRE_LIMITS: { match: RegExp; centre: string; limit: number }[] = [
  { match: /bloomington|bdsc/i, centre: 'Bloomington', limit: 120000 },
  { match: /vdrc|vienna/i, centre: 'VDRC', limit: 400000 },
  { match: /kyoto|dgrc|dggr/i, centre: 'Kyoto', limit: 200000 },
];

/** A stock number or FlyBase ID that cannot be right. */
export function numbersThatCannotBeRight(stocks: readonly Stock[]): Finding[] {
  const found: Finding[] = [];
  for (const stock of stocks) {
    const number = stock.number.trim().replace(/^[#v]/i, '');
    const centre = CENTRE_LIMITS.find((c) => c.match.test(stock.source));
    if (centre && /^\d+$/.test(number) && Number(number) > centre.limit) {
      found.push({
        id: `number:${stock.path}`,
        severity: 'problem',
        kind: 'badNumber',
        title: `${stock.name}: ${centre.centre} ${number} is not a stock number`,
        detail: `${centre.centre} numbers do not go that high, and this stock has no FlyBase ID to check it against. It may be an order or invoice number. Without a real number nobody can reorder this line.`,
        where: [place(stock)],
        fix: { kind: 'open', path: stock.path, label: 'Open the stock' },
      });
      continue;
    }
    const fb = /^FBst(\d{7})$/.exec(stock.flybase.trim());
    if (fb && /^\d+$/.test(number) && Number(fb[1]) !== Number(number)) {
      found.push({
        id: `flybase:${stock.path}`,
        severity: 'problem',
        kind: 'flybaseMismatch',
        title: `${stock.name}: the FlyBase ID and the stock number disagree`,
        detail: `${stock.flybase} is stock ${String(Number(fb[1]))}, but the stock number says ${number}. FlyBase names a Bloomington stock FBst plus its number, so one of the two is wrong.`,
        where: [place(stock)],
        fix: { kind: 'open', path: stock.path, label: 'Open the stock' },
      });
    }
  }
  return found;
}

/** A stock recorded as lost that something still expects to be there. */
export function lostButUsed(input: CheckInput): Finding[] {
  const known = byName(input.stocks);
  const found = new Map<string, Finding>();
  const used = (name: string, where: Place, what: string) => {
    const stock = meanings(name)
      .map((o) => known.get(key(o)))
      .find((s) => s !== undefined);
    if (!stock || stock.status !== 'Dead') return;
    const id = `lostButUsed:${stock.path}`;
    const already = found.get(id);
    if (already) {
      if (!already.where.some((w) => w.path === where.path)) already.where.push(where);
      return;
    }
    found.set(id, {
      id,
      severity: 'problem',
      kind: 'lostButUsed',
      title: `${stock.name} is recorded as lost but still in use`,
      detail: `${what} still expects ${stock.name}. Either the stock is not lost, or that work needs another line or a reorder.`,
      where: [place(stock), where],
      fix: null,
    });
  };
  for (const line of input.lines) {
    if (line.template) continue;
    const where = { path: line.path, name: line.name };
    for (const step of line.steps) {
      if (step.done) continue;
      for (const c of step.collections) {
        for (const part of c.source.split(/[×x]/)) used(part, where, `The line plan ${line.name}`);
      }
    }
  }
  for (const cross of input.crosses) {
    if (cross.status === 'Done' || cross.status === 'Failed') continue;
    const where = { path: cross.path, name: cross.name };
    used(cross.mother, where, `The cross ${cross.name}`);
    used(cross.father, where, `The cross ${cross.name}`);
  }
  return [...found.values()];
}

/** A quarantine with no end, or one that has passed. */
export function quarantines(input: CheckInput): Finding[] {
  return input.stocks
    .filter((s) => s.status === 'Quarantine')
    .map((stock) => {
      const over = stock.quarantineUntil !== '' && stock.quarantineUntil < input.day;
      return {
        id: `quarantine:${stock.path}`,
        severity: 'check',
        kind: 'quarantine',
        title: over
          ? `${stock.name} came out of quarantine on ${stock.quarantineUntil}`
          : `${stock.name} is in quarantine with no end date`,
        detail: over
          ? 'The record still says Quarantine. If it cleared, set it to Healthy, so a plan can use it without you having to remember.'
          : 'A quarantine with no end date stays on the record for ever, and then nobody knows whether the line can be used. Set when it ends.',
        where: [place(stock)],
        fix: { kind: 'open', path: stock.path, label: 'Open the stock' },
      };
    });
}

/**
 * What a stand-in would need and cannot find: where the vials are, how many
 * there are, how often they are flipped, and when the record was last
 * checked against the vials themselves.
 */
export function couldNotBeKept(input: CheckInput): Finding[] {
  const found: Finding[] = [];
  const stale = input.staleDays ?? 180;
  for (const stock of input.stocks) {
    if (stock.status === 'Dead') continue;
    const gaps: string[] = [];
    if (stock.location === '') gaps.push('where it is kept');
    if (stock.vials === null) gaps.push('how many vials there are');
    if (stock.flipEvery === null) gaps.push('how often it is flipped');
    if (gaps.length > 0) {
      found.push({
        id: `keep:${stock.path}`,
        severity: 'missing',
        kind: 'couldNotBeKept',
        title: `${stock.name}: ${gaps.join(', ')}`,
        detail:
          'If you were away for a month, somebody reading this record could not keep this stock alive. These are the mechanical facts, so the app can fill them in as you work.',
        where: [place(stock)],
        fix: { kind: 'open', path: stock.path, label: 'Open the stock' },
      });
    }
    if (stock.checked === '') {
      found.push({
        id: `unchecked:${stock.path}`,
        severity: 'missing',
        kind: 'neverChecked',
        title: `${stock.name} has never been checked against the vials`,
        detail:
          'The record has not been confirmed against what is actually on the shelf. Checking it marks today, so the next check knows where to start.',
        where: [place(stock)],
        fix: {
          kind: 'set',
          path: stock.path,
          changes: { checked: input.day },
          label: 'Checked today',
        },
      });
    } else if (addDays(stock.checked, stale) < input.day) {
      found.push({
        id: `stale:${stock.path}`,
        severity: 'check',
        kind: 'stale',
        title: `${stock.name} was last checked on ${stock.checked}`,
        detail: `That is more than ${String(stale)} days ago, so the genotype on the record may no longer be what is in the vial.`,
        where: [place(stock)],
        fix: {
          kind: 'set',
          path: stock.path,
          changes: { checked: input.day },
          label: 'Checked today',
        },
      });
    }
  }
  return found;
}

/**
 * A flip that is more than a whole interval overdue. The vial label carries
 * the flip dates, so the check sends you to the label rather than claiming
 * to know better than it.
 */
export function flipsOverdue(input: CheckInput): Finding[] {
  return input.stocks
    .filter((s) => s.status !== 'Dead' && s.flipEvery !== null && s.lastFlipped !== '')
    .filter((s) => addDays(s.lastFlipped, (s.flipEvery ?? 0) * 2) < input.day)
    .map((stock) => ({
      id: `flip:${stock.path}`,
      severity: 'check',
      kind: 'flipOverdue',
      title: `${stock.name} says it was last flipped on ${stock.lastFlipped}`,
      detail: `That is more than two flips ago at every ${String(stock.flipEvery)} days. The dates on the vial label are the ones to trust: read the label and set the date from it.`,
      where: [place(stock)],
      fix: {
        kind: 'set',
        path: stock.path,
        changes: { lastFlipped: input.day },
        label: 'Flipped today',
      },
    }));
}

/** A transgene with nothing recorded for what it shows. */
export function unmarkedTransgenes(stocks: readonly Stock[]): Finding[] {
  const transgene = /UAS-|-Gal4|GS\b|Switch2|GFP|mCherry|lacZ|-GS\b|P\{/;
  return stocks
    .filter((s) => s.status !== 'Dead' && s.marks.length === 0 && transgene.test(s.genotype))
    .map((stock) => ({
      id: `unmarked:${stock.path}`,
      severity: 'missing',
      kind: 'unmarked',
      title: `${stock.name}: nothing says what its transgenes show`,
      detail:
        'With "Transgenes show" empty the transgene is treated as invisible, which is safe but blind: the scheme designer cannot tell you that two lines carry the same marker, so it cannot warn you that eye colour will not separate them.',
      where: [place(stock)],
      fix: { kind: 'open', path: stock.path, label: 'Open the stock' },
    }));
}

/** A stock with no label, so there is nothing to reconcile the flips with. */
export function withoutLabels(stocks: readonly Stock[]): Finding[] {
  return stocks
    .filter((s) => s.status !== 'Dead' && s.code === '')
    .map((stock) => ({
      id: `label:${stock.path}`,
      severity: 'missing',
      kind: 'noLabel',
      title: `${stock.name} has no vial label`,
      detail:
        'The flips are written on the vial, so without a label there is nothing for the record to be checked against and a scanned vial will not open this stock.',
      where: [place(stock)],
      fix: { kind: 'open', path: stock.path, label: 'Open the stock' },
    }));
}

/** A stock with no role, so it cannot appear in the right part of the index. */
export function withoutRole(stocks: readonly Stock[]): Finding[] {
  return stocks
    .filter((s) => s.status !== 'Dead' && s.role === 'Other')
    .map((stock) => ({
      id: `role:${stock.path}`,
      severity: 'missing',
      kind: 'noRole',
      title: `${stock.name}: not said what it is for`,
      detail:
        'Driver, reporter, effector, mutant, control or balancer. The index is grouped by this, so without it the line lands under "Not sorted yet".',
      where: [place(stock)],
      fix: { kind: 'open', path: stock.path, label: 'Open the stock' },
    }));
}

const ORDER: Record<Severity, number> = { problem: 0, check: 1, missing: 2 };

/**
 * Every check, in one list, worst first. Nothing is written: a finding with
 * a `set` fix offers it, and the person applies it.
 */
export function checkRecords(input: CheckInput): Finding[] {
  const found = [
    ...duplicates(input.stocks),
    ...namedWithoutRecord(input),
    ...pagesDisagree(input),
    ...lostButUsed(input),
    ...numbersThatCannotBeRight(input.stocks),
    ...factsInProse(input.stocks),
    ...assumedFacts(input.stocks),
    ...importLeftovers(input.stocks),
    ...quarantines(input),
    ...flipsOverdue(input),
    ...unmarkedTransgenes(input.stocks),
    ...withoutRole(input.stocks),
    ...withoutLabels(input.stocks),
    ...couldNotBeKept(input),
  ];
  return found.sort(
    (a, b) => ORDER[a.severity] - ORDER[b.severity] || a.title.localeCompare(b.title),
  );
}

/**
 * Whether a page is worth checking against the records: one whose title
 * speaks of lines or stocks. Its tables are then read, and a page with no
 * table about lines produces nothing, so a wrong guess here costs nothing.
 */
export function isIndexCandidate(title: string, path: string): boolean {
  if (!path.toLowerCase().endsWith('.md')) return false;
  return /\b(lines?|stocks?|strains?|genotypes?)\b/i.test(title);
}

/** How many findings of each severity, for the heading. */
export function countBySeverity(found: readonly Finding[]): Record<Severity, number> {
  const counts: Record<Severity, number> = { problem: 0, check: 0, missing: 0 };
  for (const f of found) counts[f.severity] += 1;
  return counts;
}

/** The findings about one stock, for showing beside it. */
export function forStock(found: readonly Finding[], path: string): Finding[] {
  return found.filter((f) => f.where.some((w) => w.path === path));
}

export type { IndexClaim };
