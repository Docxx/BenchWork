/**
 * The on-demand check, and what the app can fill in for itself.
 *
 * Nothing here runs on its own. A note is never marked up as you write it:
 * the check runs when you ask for it, says plainly what it found, and offers
 * the keys it can read out of the note you already wrote, so the app does
 * the typing rather than you.
 */

import {
  assayOf,
  assaysIn,
  genotypeKey,
  linkName,
  FLY_EXPERIMENT,
  parseDose,
  type Assay,
  type Experiment,
  type Group,
} from './experiments';

/** What the vault holds, for checking an experiment's links against it. */
export interface World {
  stocks: readonly { name: string; genotype: string; path: string }[];
  /** Transgenic line plans, which an experiment may name instead of a stock. */
  lines: readonly { name: string; path: string }[];
  crosses: readonly {
    name: string;
    path: string;
    motherGenotype: string;
    fatherGenotype: string;
  }[];
  /** Titles of the vault's pages, for links that are not fly records. */
  pages: readonly { title: string; path: string }[];
}

export const SEVERITIES = ['problem', 'gap'] as const;
export type Severity = (typeof SEVERITIES)[number];

export interface Finding {
  /** Which part of the schema it is about, such as `lines` or `dose`. */
  key: string;
  /** `problem`: something is wrong. `gap`: something useful is missing. */
  severity: Severity;
  /** One plain sentence. */
  text: string;
}

export interface Suggestion {
  key: string;
  value: unknown;
  /** Where it came from, such as "from the Work Done table". */
  because: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function known(world: World, target: string): boolean {
  const name = linkName(target).toLowerCase();
  if (name === '') return false;
  const lists = [world.stocks, world.lines, world.crosses];
  if (lists.some((list) => list.some((item) => item.name.toLowerCase() === name))) return true;
  return world.pages.some((p) => p.title.toLowerCase() === name);
}

const parts = (text: string) =>
  genotypeKey(text)
    .split(' ')
    .filter((w) => w !== '');

/**
 * The stocks or line plans a written genotype names. A record matches when
 * every word of its own name appears in the genotype, so `daGS` matches
 * `daGS>UAS-PGRP-LE; Drs-GFP` and `w1118` does not.
 */
export function matchLines(world: World, genotype: string): { name: string; path: string }[] {
  const words = parts(genotype);
  if (words.length === 0) return [];
  const records = [...world.stocks, ...world.lines];
  const found = records.filter((record) => {
    const own = parts(record.name);
    return own.length > 0 && own.every((w) => words.includes(w));
  });
  const seen = new Set<string>();
  return found
    .filter((f) => !seen.has(f.path) && (seen.add(f.path), true))
    .map(({ name, path }) => ({ name, path }));
}

/** The doses in a note, written in more than one unit. */
function mixedUnits(exp: Experiment): string[] {
  const units = new Set<string>();
  if (exp.dose) units.add(exp.dose.unit);
  for (const g of exp.groups) if (g.dose) units.add(g.dose.unit);
  units.delete('%');
  return [...units];
}

const INDUCED = (g: Group) => g.dose !== null && !g.control;

/**
 * What is wrong or missing in an experiment note. Order is worst first, so a
 * short report can show the top few.
 */
export function checkExperiment(exp: Experiment, world: World): Finding[] {
  const findings: Finding[] = [];
  const problem = (key: string, text: string) => findings.push({ key, severity: 'problem', text });
  const gap = (key: string, text: string) => findings.push({ key, severity: 'gap', text });
  const finished = exp.status === 'Done' || exp.status === 'Analysed';

  // Links that point at nothing: the worst kind, because they look right.
  for (const [key, targets] of [
    ['lines', exp.lines],
    ['cross', exp.cross === '' ? [] : [exp.cross]],
    ['plan', exp.plan === '' ? [] : [exp.plan]],
    ['project', exp.project === '' ? [] : [exp.project]],
  ] as const) {
    for (const target of targets) {
      if (target.includes('[[') && !known(world, target)) {
        problem(key, `${target} is not a stock, a line plan, a cross or a page in this vault.`);
      }
    }
  }

  if (exp.date === '') gap('date', 'No date, in the keys or in the note.');
  else if (!DAY.test(exp.date))
    problem('date', `The date "${exp.date}" is not written YYYY-MM-DD.`);

  if (exp.unknownAssays.length > 0) {
    problem('assay', `"${exp.unknownAssays.join('", "')}" is not an assay the app knows.`);
  } else if (exp.assays.length === 0) {
    gap('assay', 'No assay named.');
  }

  if (exp.lines.length === 0 && exp.cross === '') {
    gap('lines', 'No fly line linked, so this note is the only place the flies are named.');
  }

  // A molar dose cannot be compared with a dose per volume unless the app
  // knows what was fed, so this one matters more than it looks.
  if (exp.dose !== null && exp.dose.perMl === null) {
    problem(
      'dose',
      `The dose ${exp.dose.text} is a concentration, so it needs the inducer to be named to compare it with doses in µg/ml.`,
    );
  }
  const units = mixedUnits(exp);
  if (units.length > 1) {
    problem(
      'dose',
      `Doses in this note are written in ${units.join(' and ')}, so they do not compare.`,
    );
  }
  if (exp.dose !== null && exp.inducer === '') {
    gap('inducer', 'A dose is given but nothing says what was fed.');
  }

  const induced = exp.groups.filter(INDUCED);
  if (induced.length > 0 && !exp.groups.some((g) => g.control)) {
    problem('groups', 'Every group was induced: no vehicle or uninduced control in this note.');
  }
  if (induced.length > 0 && exp.vehicle === '') {
    gap('vehicle', 'Nothing says what the inducer was dissolved in.');
  }

  if (finished && exp.data === '') {
    gap('data', 'Nothing says where the result files are.');
  }
  if (finished && exp.n === null && exp.groups.length === 0) {
    gap('n', 'Nothing says how many flies.');
  }
  if (exp.genotype !== '' && exp.groups.length > 0) {
    const key = genotypeKey(exp.genotype);
    if (!exp.groups.some((g) => genotypeKey(g.genotype) === key)) {
      problem(
        'genotype',
        `The genotype key says ${exp.genotype}, which is not one of the genotypes in the note.`,
      );
    }
  }

  const order = { problem: 0, gap: 1 };
  return findings.sort((a, b) => order[a.severity] - order[b.severity]);
}

/**
 * The keys the app can fill in from a note already written: the date in its
 * title, the assay in its headings, the dose in its table, the stocks its
 * genotypes name. Only keys that are not already set, and only where the
 * note says it plainly.
 */
export function suggestions(
  exp: Experiment,
  world: World,
  properties: Record<string, unknown>,
  body: string,
): Suggestion[] {
  const out: Suggestion[] = [];
  const unset = (key: string) => {
    const value = properties[key];
    if (value === undefined || value === null) return true;
    if (Array.isArray(value)) return value.length === 0;
    if (typeof value === 'string') return value.trim() === '';
    return typeof value === 'number' || typeof value === 'boolean' ? false : true;
  };

  if (unset('date') && DAY.test(exp.date)) {
    out.push({ key: 'date', value: exp.date, because: 'the date written in the note' });
  }

  if (unset('assay') && unset('assays')) {
    // The table's own Experiment column is firmest, then the headings.
    const fromTable = exp.groups.map((g) => assayOf(g.assay)).filter((a): a is Assay => a !== null);
    const found: Assay[] =
      exp.assays.length > 0
        ? exp.assays
        : fromTable.length > 0
          ? [...new Set(fromTable)]
          : assaysIn(body, exp.title);
    if (found.length > 0) {
      out.push({
        key: 'assay',
        value: found.length === 1 ? found[0] : found,
        because: found.length === 1 ? 'the assay the note is about' : 'the assays the note covers',
      });
    }
  }

  if (unset('lines') && unset('line') && exp.cross === '') {
    const genotypes = exp.groups.map((g) => g.genotype).concat(exp.genotype);
    const matched = new Map<string, string>();
    for (const genotype of genotypes) {
      for (const found of matchLines(world, genotype)) matched.set(found.path, found.name);
    }
    if (matched.size > 0) {
      out.push({
        key: 'lines',
        value: [...matched.values()].map((name) => `[[${name}]]`),
        because: 'the stocks whose names the genotypes in the note carry',
      });
    }
  }

  if (unset('inducer') && exp.inducer !== '') {
    out.push({ key: 'inducer', value: exp.inducer, because: 'what the note says was fed' });
  }

  if (unset('dose') && exp.dose !== null) {
    out.push({
      key: 'dose',
      value: exp.dose.text,
      because: exp.groups.length > 0 ? 'the highest dose in the table' : 'the dose in the note',
    });
  }

  if (unset('vehicle')) {
    const vehicle = vehicleIn(body);
    if (vehicle !== '') {
      out.push({ key: 'vehicle', value: vehicle, because: 'the diluent named in the note' });
    }
  }

  if (unset('n') && exp.n !== null) {
    out.push({ key: 'n', value: exp.n, because: 'the flies counted in the table' });
  }

  if (unset('sex') && exp.sex !== '') {
    out.push({ key: 'sex', value: exp.sex, because: 'the flies the note describes' });
  }

  if (unset('induced') && exp.inducedFor !== null) {
    out.push({
      key: 'induced',
      value: `${String(exp.inducedFor)} h`,
      because: 'when the note says the readout was taken',
    });
  }

  if (unset('type')) {
    out.push({ key: 'type', value: FLY_EXPERIMENT, because: 'this note records an experiment' });
  }

  return out;
}

/** `4% EtOH`, from however the note writes its diluent. */
function vehicleIn(body: string): string {
  const match = /(\d+(?:\.\d+)?)\s*%\s*(?:concentration\s*)?(?:et[o0]h|ethanol)/i.exec(body);
  if (match?.[1] !== undefined) return `${match[1]}% EtOH`;
  const other = /(?:et[o0]h|ethanol)\s*(?:at\s*)?(\d+(?:\.\d+)?)\s*%/i.exec(body);
  if (other?.[1] !== undefined) return `${other[1]}% EtOH`;
  return /\bet[o0]h\b|\bethanol\b/i.test(body) ? 'EtOH' : '';
}

/** A dose the plan asks for against the dose actually fed, in µg/ml. */
export function doseAgrees(planned: string, actual: string, inducer: string): boolean | null {
  const a = parseDose(planned, inducer);
  const b = parseDose(actual, inducer);
  if (a === null || b === null || a.perMl === null || b.perMl === null) return null;
  // Within a tenth is the same dose written two ways.
  return Math.abs(a.perMl - b.perMl) / Math.max(a.perMl, b.perMl) < 0.1;
}

/** The check as a few plain lines, for a message or a report. */
export function reportLines(exp: Experiment, findings: readonly Finding[]): string[] {
  if (findings.length === 0) return [`${exp.title}: nothing to fix.`];
  return [
    `${exp.title}:`,
    ...findings.map((f) => `- ${f.severity === 'problem' ? 'Problem' : 'Missing'}: ${f.text}`),
  ];
}
