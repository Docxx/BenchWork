/**
 * The experiment schema: a light convention over notes that stay
 * hand-written Markdown.
 *
 * An experiment record is an ordinary page whose frontmatter says
 * `type: experiment`. Every key is optional, so a note with none of them is
 * still a note and still opens the same without BenchWork. What the keys buy
 * is one place for the things that otherwise live only in the prose: which
 * fly lines the flies came from, what they were fed, and where the result
 * files sit.
 *
 * Nothing here writes. Reading is forgiving on purpose: the same fact is
 * written several ways across the vault (`400µg/ml RU486`, `RU486 400ug/mL
 * with 4% EtoH`, `200 µM RU486`), so the reader takes them all and keeps
 * what was written beside what it understood.
 */

export const EXPERIMENT = 'experiment';
/**
 * Fly room's own page type for experiment notes, with fly fields such as
 * lines, cross and inducer. Research already owns `experiment`, and two
 * modules cannot register one type, so Fly room's has its own name; notes of
 * either type are read as experiment records.
 */
export const FLY_EXPERIMENT = 'fly-experiment';
export const PLAN_TYPES = ['experimental-plan', 'experiment-plan'] as const;

export const STATUSES = ['Planned', 'Running', 'Done', 'Analysed', 'Abandoned'] as const;
export type ExperimentStatus = (typeof STATUSES)[number];

/** The assays in use, as they are named in reports. */
export const ASSAYS = [
  'Fluorescence',
  'qPCR',
  'DAM',
  'Climbing',
  'Longevity',
  'VBFP',
  'Locomotion',
  'Dissection',
  'Injection',
  'Survival',
] as const;
export type Assay = (typeof ASSAYS)[number];

/**
 * The other names each assay goes by in the notes, lower case. An assay
 * written any of these ways is read as the one name, so a search for one
 * assay finds every note about it.
 */
const ASSAY_WORDS: Record<Assay, string[]> = {
  Fluorescence: ['fluorescence', 'imaging', 'ctcf', 'microscopy', 'gfp', 'mcherry'],
  qPCR: ['qpcr', 'rt-qpcr', 'rtqpcr', 'cdna', 'expression'],
  DAM: ['dam', 'sleep', 'circadian', 'activity monitor'],
  Climbing: ['climbing', 'negative geotaxis', 'geotaxis', 'rapid iterative negative geotaxis'],
  Longevity: ['longevity', 'lifespan', 'life span'],
  VBFP: ['vbfp', 'vbfd', 'vbdm', 'feeding decision', 'value based feeding', 'value-based feeding'],
  Locomotion: ['locomotion', 'larval tracking', 'larvae locomotion', 'open field'],
  Dissection: ['dissection', 'dissections', 'gut dissection', 'fat body'],
  Injection: ['injection', 'injections', 'prick', 'microinjection'],
  Survival: ['survival'],
};

/** An inducer's molar mass, for reading a dose written either way. */
export const MOLAR_MASS: Record<string, number> = { RU486: 429.6, mifepristone: 429.6 };

export const DOSE_UNITS = ['µg/ml', 'mg/ml', 'µM', 'mM', '%'] as const;
export type DoseUnit = (typeof DOSE_UNITS)[number];

export interface Dose {
  /** What was written, kept as it was: `400ug/mL`. */
  text: string;
  value: number;
  unit: DoseUnit;
  /** In µg/ml, where the unit and the inducer allow it, else null. */
  perMl: number | null;
}

/** One group of flies in an experiment: a row of a Work Done table. */
export interface Group {
  /** The assay the row names, where the table has a column for it. */
  assay: string;
  /** As written: `daGS>UAS-PGRP-LE; Drs-GFP`, or `daGS only`. */
  genotype: string;
  /** As written: `400µg/ml RU486`, `EtoH at 4%`. */
  treatment: string;
  dose: Dose | null;
  /** How many flies, or null. */
  n: number | null;
  /** Whether this group is the vehicle or uninduced control. */
  control: boolean;
}

export interface Experiment {
  path: string;
  title: string;
  /** `YYYY-MM-DD`, or empty. */
  date: string;
  /** `[[Immunofly]]`, or empty. */
  project: string;
  /** `[[Immunofly Experimental Plan]]`: the plan this run belongs to. */
  plan: string;
  status: ExperimentStatus;
  assays: Assay[];
  /** Assay words written in the note that are not in the vocabulary. */
  unknownAssays: string[];
  /** `[[daGS]]`: the stocks or line plans the flies came from. */
  lines: string[];
  /** `[[cross]]`: the cross that produced them, or empty. */
  cross: string;
  /** The genotype as written, when the whole experiment is one genotype. */
  genotype: string;
  inducer: string;
  dose: Dose | null;
  vehicle: string;
  /** How long after induction the readout was taken, in hours, or null. */
  inducedFor: number | null;
  sex: string;
  /** Age at the readout, in days, or null. */
  age: number | null;
  n: number | null;
  /** Where the result files sit: a folder, a link or a path. */
  data: string;
  groups: Group[];
  tags: string[];
}

// ---- reading values ----

function str(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function strings(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(str).filter((v) => v !== '');
  const one = str(value);
  if (one === '') return [];
  // `daGS, UAS-PGRP-LE` or `[[daGS]] [[Drs-GFP]]`, but never inside a link.
  if (one.includes('[[')) return [...one.matchAll(/\[\[[^\]]+\]\]/g)].map((m) => m[0]);
  return one
    .split(/[;,]/)
    .map((v) => v.trim())
    .filter((v) => v !== '');
}

function num(value: unknown): number | null {
  const n = Number(str(value).replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) && n !== 0 ? n : null;
}

function status(value: unknown): ExperimentStatus {
  const want = str(value).toLowerCase();
  return STATUSES.find((s) => s.toLowerCase() === want) ?? 'Planned';
}

/** The one name for an assay written any of its usual ways, or null. */
export function assayOf(written: string): Assay | null {
  const text = written.toLowerCase().trim();
  if (text === '') return null;
  const exact = ASSAYS.find((a) => a.toLowerCase() === text);
  if (exact) return exact;
  for (const assay of ASSAYS) {
    if (ASSAY_WORDS[assay].some((w) => text === w || text.includes(w))) return assay;
  }
  return null;
}

const UNITS: { pattern: RegExp; unit: DoseUnit }[] = [
  { pattern: /^(?:ug|µg|μg|mcg)\s*\/\s*m?l$/i, unit: 'µg/ml' },
  { pattern: /^mg\s*\/\s*m?l$/i, unit: 'mg/ml' },
  { pattern: /^(?:um|µm|μm)$/i, unit: 'µM' },
  { pattern: /^mm$/i, unit: 'mM' },
  { pattern: /^%$/, unit: '%' },
];

const DOSE =
  /(\d+(?:\.\d+)?)\s*(ug\s*\/\s*m?l|µg\s*\/\s*m?l|μg\s*\/\s*m?l|mcg\s*\/\s*m?l|mg\s*\/\s*m?l|um|µm|μm|mm|%)/i;

/**
 * A dose written any of the ways the notes use it. With the inducer's molar
 * mass, a molar dose is also given in µg/ml, so `200 µM` and `400 µg/ml` can
 * be compared at all.
 */
export function parseDose(written: string, inducer = ''): Dose | null {
  const match = DOSE.exec(written);
  if (!match) return null;
  const [whole, amount = '', written_unit = ''] = match;
  const value = Number(amount);
  const found = UNITS.find((u) => u.pattern.test(written_unit.replace(/\s+/g, '')));
  if (!Number.isFinite(value) || value <= 0 || !found) return null;
  const mass =
    MOLAR_MASS[inducer] ??
    MOLAR_MASS[
      Object.keys(MOLAR_MASS).find((k) => written.toLowerCase().includes(k.toLowerCase())) ?? ''
    ];
  let perMl: number | null = null;
  if (found.unit === 'µg/ml') perMl = value;
  else if (found.unit === 'mg/ml') perMl = value * 1000;
  else if (mass !== undefined && found.unit === 'µM') perMl = (value * mass) / 1000;
  else if (mass !== undefined && found.unit === 'mM') perMl = value * mass;
  return {
    text: whole.trim(),
    value,
    unit: found.unit,
    perMl: perMl === null ? null : Math.round(perMl * 100) / 100,
  };
}

/** How many hours after induction, from `6 h`, `6 hours post-induction`, `24h`. */
export function parseHours(written: string): number | null {
  const match = /(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|d|day|days)\b/i.exec(written);
  if (!match) return null;
  const value = Number(match[1] ?? '');
  if (!Number.isFinite(value) || value <= 0) return null;
  return /^d/i.test(match[2] ?? '') ? value * 24 : value;
}

/** Age in days, from `5 days`, `day 21`, `5d`. */
export function parseDays(written: string): number | null {
  const match = /(?:day\s*)?(\d+(?:\.\d+)?)\s*(?:d|day|days)?\b/i.exec(written.trim());
  if (!match) return null;
  const value = Number(match[1] ?? '');
  return Number.isFinite(value) && value >= 0 ? value : null;
}

const SEXES: [RegExp, string][] = [
  [/\bmales?\b|\bmale\b|♂/i, 'male'],
  [/\bfemales?\b|♀/i, 'female'],
  [/\bmixed\b|\bboth\b/i, 'mixed'],
];

export function parseSex(written: string): string {
  if (/\bfemale/i.test(written)) return 'female';
  return SEXES.find(([pattern]) => pattern.test(written))?.[1] ?? '';
}

/** Whether a treatment is a vehicle or uninduced control rather than a dose. */
export function isControl(treatment: string): boolean {
  const text = treatment.toLowerCase();
  if (/\b(control|vehicle|diluent|uninduced|uncrossed|untreated|none)\b/.test(text)) return true;
  // Ethanol with no inducer named is the diluent on its own.
  const ethanolOnly = /\b(etoh|ethanol)\b/.test(text) && !/\bru\s?486\b|mifepristone/.test(text);
  return ethanolOnly;
}

/**
 * The genotype with the many ways of writing a cross levelled out, for
 * matching only: `daGS>UAS-PGRP-LE; Drs-GFP`, `daGS::PGRP-LE;Drs-GFP` and
 * `daGS;PGRP-LE. Drs-GFP` all come out the same. Never shown to anyone, and
 * never written back to a note.
 */
export function genotypeKey(genotype: string): string {
  return genotype
    .toLowerCase()
    .replace(/\buas-/g, '')
    .replace(/\s*(?:>|::|x|×|\/|\.|;|,|\+)\s*/g, ' ')
    .replace(/\bonly\b|\bdriver\b|\bcrossed\b/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w !== '')
    .sort()
    .join(' ');
}

/** The name inside `[[name]]`, or the text itself when it is not a link. */
export function linkName(target: string): string {
  const match = /^\[\[([^\]]+)\]\]$/.exec(target.trim());
  const inner = match?.[1] ?? target.trim();
  // `[[folder/page|Shown]]` means the page, under whatever name is shown.
  const named = inner.split('|')[0] ?? inner;
  return (named.split('/').at(-1) ?? named).trim();
}

// ---- the record ----

/**
 * An experiment, from a page's frontmatter and its text. Keys that are
 * there win; anything missing is read from the note itself where it can be,
 * so a note already written by hand needs no retyping.
 */
export function readExperiment(
  path: string,
  properties: Record<string, unknown>,
  body = '',
): Experiment {
  const title = str(properties['title']) || (path.split('/').at(-1) ?? path).replace(/\.md$/i, '');
  const inducer = str(properties['inducer']);
  const written = str(properties['dose']);
  const groups = readGroups(body, inducer);
  const assays = strings(properties['assay'] ?? properties['assays']);
  const named = assays.map((a) => ({ written: a, assay: assayOf(a) }));
  const fromGroups = groups.length > 0;

  const date = str(properties['date']).slice(0, 10) || dateIn(body) || dateIn(title);
  const dose = (written === '' ? null : parseDose(written, inducer)) ?? doseIn(groups);
  const genotype = str(properties['genotype']) || oneGenotype(groups);

  return {
    path,
    title,
    date,
    project: str(properties['project']),
    plan: str(properties['plan']),
    status: status(properties['status']),
    assays: named.map((n) => n.assay).filter((a): a is Assay => a !== null),
    unknownAssays: named.filter((n) => n.assay === null).map((n) => n.written),
    lines: strings(properties['lines'] ?? properties['line']),
    cross: str(properties['cross']),
    genotype,
    inducer: inducer || inducerIn(body),
    dose,
    vehicle: str(properties['vehicle']),
    inducedFor: parseHours(str(properties['induced'])) ?? parseHours(body.slice(0, 2000)),
    // The tables often say "20 males" in the flies column, which is firmer
    // than prose about virgins collected for a cross, so it is read first.
    sex:
      parseSex(str(properties['sex'])) ||
      (fromGroups ? parseSex(tableText(body)) : '') ||
      parseSex(body.slice(0, 1200)),
    age: str(properties['age']) === '' ? null : parseDays(str(properties['age'])),
    n: num(properties['n']) ?? totalN(groups),
    data: str(properties['data']),
    groups,
    tags: strings(properties['tags']).map((t) => t.replace(/^#/, '')),
  };
}

function dateIn(text: string): string {
  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(text);
  if (iso) return `${iso[1] ?? ''}-${iso[2] ?? ''}-${iso[3] ?? ''}`;
  // `02/03/2026` and `19-11-2024` are both day first, as the notes write them.
  const dmy = /\b(\d{2})[/-](\d{2})[/-](\d{4})\b/.exec(text);
  return dmy ? `${dmy[3] ?? ''}-${dmy[2] ?? ''}-${dmy[1] ?? ''}` : '';
}

function inducerIn(text: string): string {
  if (/\bru\s?-?486\b/i.test(text)) return 'RU486';
  if (/\bmifepristone\b/i.test(text)) return 'mifepristone';
  return '';
}

/** The highest dose of the groups, as the one the experiment is about. */
function doseIn(groups: readonly Group[]): Dose | null {
  const doses = groups.map((g) => g.dose).filter((d): d is Dose => d !== null);
  if (doses.length === 0) return null;
  return doses.reduce((a, b) => ((b.perMl ?? b.value) > (a.perMl ?? a.value) ? b : a));
}

function oneGenotype(groups: readonly Group[]): string {
  const keys = new Set(groups.map((g) => genotypeKey(g.genotype)).filter((k) => k !== ''));
  return keys.size === 1 ? (groups.find((g) => g.genotype !== '')?.genotype ?? '') : '';
}

function totalN(groups: readonly Group[]): number | null {
  const counts = groups.map((g) => g.n).filter((n): n is number => n !== null);
  return counts.length === 0 ? null : counts.reduce((a, b) => a + b, 0);
}

// ---- the Work Done table ----

const HEADINGS: Record<keyof Pick<Group, 'genotype' | 'treatment' | 'n'> | 'assay', RegExp> = {
  assay: /^(experiment|assay)$/i,
  genotype: /^(genotype|genotype of flies|line|lines|flies)$/i,
  treatment: /^(treatment|food|drug|dose|induction)$/i,
  n: /^(n|no of flies|no\. of flies|number of flies|flies|count)$/i,
};

function cells(row: string): string[] {
  return row
    .replace(/^\s*\|/, '')
    .replace(/\|\s*$/, '')
    .split('|')
    .map((c) => c.trim());
}

const SEPARATOR = /^[\s|:-]+$/;

/**
 * The groups of flies in a note's tables. The tables are written by hand, so
 * the header row is whichever row names a genotype or a treatment column, not
 * necessarily the first: these notes often start the table with a blank
 * header and put the real one underneath.
 */
export function readGroups(body: string, inducer = ''): Group[] {
  return tableGroups(body, inducer).groups;
}

/**
 * The groups, and whether the table counted the flies. A table with no
 * count is as likely to be an index of lines as a day's work, so the count
 * is what lets an untyped note be read as a record at all.
 */
export function tableGroups(body: string, inducer = ''): { groups: Group[]; counted: boolean } {
  const rows = body.split(/\r?\n/).filter((l) => l.trim().startsWith('|'));
  if (rows.length === 0) return { groups: [], counted: false };
  let columns: Record<string, number> | null = null;
  let counted = false;
  const groups: Group[] = [];
  for (const row of rows) {
    const values = cells(row);
    if (values.every((v) => v === '' || SEPARATOR.test(v))) continue;
    const found = headerColumns(values);
    if (found) {
      columns = found;
      if (found['n'] !== undefined) counted = true;
      continue;
    }
    if (!columns) continue;
    const found_columns = columns;
    const at = (key: string) => {
      const index = found_columns[key];
      return index === undefined ? '' : (values[index] ?? '').replace(/\*\*/g, '').trim();
    };
    const genotype = at('genotype');
    const treatment = at('treatment');
    if (genotype === '' && treatment === '') continue;
    const count = Number(at('n').match(/\d+/)?.[0] ?? '');
    groups.push({
      assay: at('assay'),
      genotype,
      treatment,
      dose: parseDose(treatment, inducer),
      n: Number.isFinite(count) && count > 0 ? count : null,
      control: isControl(treatment),
    });
  }
  return { groups, counted };
}

function headerColumns(values: readonly string[]): Record<string, number> | null {
  const columns: Record<string, number> = {};
  values.forEach((value, index) => {
    const heading = value.replace(/\*\*/g, '').trim();
    for (const [key, pattern] of Object.entries(HEADINGS)) {
      if (pattern.test(heading) && columns[key] === undefined) columns[key] = index;
    }
  });
  // A row is the header only once it names the flies and what was done to them.
  const real = columns['genotype'] !== undefined && columns['treatment'] !== undefined;
  return real ? columns : null;
}

/** Every table row in a note, as plain text. */
export function tableText(body: string): string {
  return body
    .split(/\r?\n/)
    .filter((l) => l.trim().startsWith('|'))
    .map((l) => cells(l).join(' '))
    .join('\n');
}

/**
 * The assays a note is about: from its title, its headings and its tables.
 * Loose prose is left out on purpose, because a line about what to do
 * tomorrow would otherwise be read as an assay done today.
 */
export function assaysIn(body: string, title = ''): Assay[] {
  const found = new Set<Assay>();
  const lines = [title, ...body.split(/\r?\n/).filter((l) => /^\s*(#{1,6}\s|\|)/.test(l))];
  for (const line of lines) {
    const text = line.trimStart().startsWith('|') ? cells(line).join(' ') : line;
    for (const assay of ASSAYS) {
      if (ASSAY_WORDS[assay].some((w) => text.toLowerCase().includes(w))) found.add(assay);
    }
  }
  return [...found];
}
