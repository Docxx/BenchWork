/**
 * The cross scheme designer: from the stocks in the collection to a target
 * genotype, generation by generation. Every cross is worked out with the
 * same `cross()` engine the Cross planner uses, so a scheme and the planner
 * can never disagree.
 *
 * Two ways in. `combine` takes two lines and says whether their alleles of
 * interest assort freely or have to be recombined onto one chromosome, and
 * what each route costs. `designScheme` searches for routes to any target.
 *
 * The rule that shapes a scheme: a class of progeny can only be kept if
 * sight can pick it out from its siblings. An allele with no visible marker
 * is followed through the balancer on its other copy; where that runs out,
 * the step asks for PCR or a progeny test rather than pretending a marker
 * can do the work. Recombination itself is not modelled, so two alleles
 * wanted on one copy give a recombination screen, not a cross.
 */
import {
  alleles,
  CHROMOSOMES,
  cross,
  DEFAULT_MARKERS,
  formatGenotype,
  formatPair,
  markerOf,
  parseGenotype,
  type Genotype,
  type Marker,
  type Pair,
  type Progeny,
  type Sex,
} from './genetics';
import { DEFAULT_TIMINGS, nearestTemperature, type Temperature, type Timing } from './schedule';

/**
 * Alleles that say nothing about what a line carries: wild type, the usual
 * eye and body colour backgrounds, and the common wild-type references.
 * Added to from the options.
 */
const BACKGROUND =
  /^(\+|y|w|y\[1\]|w\[?1118\]?|w\[\+[^\]]*\]|ry|e|bw|st|cn|sn|f|iso|Oregon-?R|OreR|Canton-?S|Y)$/i;

export interface SchemeOptions {
  markers?: readonly Marker[];
  /** Alleles that kill in two copies, besides lethal markers and `l(…)`. */
  lethal?: readonly string[];
  /** More alleles to treat as background. */
  background?: readonly string[];
  temperature?: number;
  timings?: Record<Temperature, Timing>;
  /** At most this many generations. 1 to 8, default 6. */
  maxGenerations?: number;
  /** Stock names to try first. */
  prefer?: readonly string[];
  /** Stock names to leave out. */
  avoid?: readonly string[];
  /**
   * How often the two alleles of a recombination recombine, from 0 to 1.
   * Default 0.1, about 10 map units apart.
   */
  recombinationRate?: number;
}

/** A line the scheme can cross: a stock, or a class kept from an earlier step. */
export interface SchemeSource {
  /** As the scheme writes it, such as `BL 58987` or `G2 virgins`. */
  label: string;
  genotype: Genotype;
  /** The stock's name, when it is a stock in the collection. */
  stock?: string;
  /** The step it was kept from, by label. */
  from?: string;
  /** Which sex is kept, or null for both. */
  sex: Sex | null;
}

/** What to do when no marker can tell the wanted class from its siblings. */
export interface Confirmation {
  kind: 'PCR' | 'progeny test';
  /** The alleles to test for. */
  alleles: string[];
  why: string;
  /** Flies, or lines, to test per candidate vial. */
  perLine: number;
}

/** What to keep at a step, and how to tell it apart. */
export interface Selection {
  /** Markers the wanted class shows. */
  keep: string[];
  /** Markers its siblings show and it does not. */
  discard: string[];
  /** The sex to keep, or null when the same key picks out both. */
  sex: Sex | null;
  /** Virgins and their brothers are both kept, for a sib-cross. */
  bothSexes: boolean;
  /** The class is wanted as virgins, because it mothers the next step. */
  virgins: boolean;
  /** Sight alone picks the class out from its surviving siblings. */
  bySight: boolean;
  confirm: Confirmation | null;
}

export interface SchemeStep {
  /** `G1`, `G2` and so on. */
  label: string;
  title: string;
  mothers: SchemeSource;
  fathers: SchemeSource;
  /** The class to keep, as the cross engine gives it. */
  keep: Progeny;
  selection: Selection;
  /** Days from setting the cross up to having the progeny in hand. */
  days: number;
  notes: string[];
}

/** Two alleles that have to end up on one copy of a chromosome. */
export interface RecombinationScreen {
  /** `X`, `2` or `3`. */
  chromosome: string;
  alleles: [string, string];
  /** The rate assumed, from 0 to 1. */
  rate: number;
  /** Lines to screen for a 95% chance of at least one recombinant. */
  lines: number;
  /** Generations this screen adds. */
  generations: number;
  note: string;
}

export interface Scheme {
  target: Genotype;
  generations: number;
  steps: SchemeStep[];
  /** Screens the scheme cannot avoid, because two alleles share a chromosome. */
  recombination: RecombinationScreen[];
  /** Steps that need PCR or a progeny test, because sight runs out. */
  confirmations: number;
  /** Days from the first cross to the finished line. */
  days: number;
  /** Stocks the scheme needs that are not in the collection. */
  missing: string[];
  notes: string[];
  /** Other routes found, longest last. */
  alternatives: Scheme[];
}

export type SchemeResult = Scheme | { reason: string };

export function isScheme(result: SchemeResult): result is Scheme {
  return 'steps' in result;
}

/**
 * An allele worth following: not wild type, not background, not a marker,
 * and not a lethal. A lethal is something a scheme has to shed, not carry,
 * so it never belongs in a target.
 */
export function followed(copy: string, options: SchemeOptions = {}): string[] {
  const markers = options.markers ?? DEFAULT_MARKERS;
  const extra = (options.background ?? []).map((b) => b.trim().toLowerCase());
  const lethal = (options.lethal ?? []).map((l) => l.trim());
  return alleles(copy).filter(
    (a) =>
      !BACKGROUND.test(a) &&
      !/^l\(/.test(a) &&
      !lethal.includes(a) &&
      !extra.includes(a.toLowerCase()) &&
      markerOf(a, markers) === null,
  );
}

/**
 * Every allele on a copy that says something about the fly: the ones being
 * followed, and the balancers and lethals too. Telling two classes apart
 * means telling these apart, so a lethal hiding opposite a wild-type
 * chromosome counts even though nobody wants to keep it.
 */
export function meaningful(copy: string, options: SchemeOptions = {}): string[] {
  const extra = (options.background ?? []).map((b) => b.trim().toLowerCase());
  return alleles(copy).filter((a) => !BACKGROUND.test(a) && !extra.includes(a.toLowerCase()));
}

/** The alleles of interest a genotype carries, chromosome by chromosome. */
export function carried(genotype: Genotype, options: SchemeOptions = {}): string[][] {
  return genotype.map((pair) => {
    const found = new Set<string>();
    for (const copy of pair) for (const a of followed(copy, options)) found.add(a);
    return [...found];
  });
}

/** A genotype as it is written on a vial: trailing wild-type chromosomes left off. */
export function written(genotype: Genotype): string {
  return formatGenotype(genotype).replace(/(\s;\s\+)+$/, '');
}

/** Lines to screen for a 95% chance of at least one recombinant. */
export function linesToScreen(rate: number, confidence = 0.95): number {
  const r = Math.min(Math.max(rate, 0.0005), 0.5);
  return Math.max(1, Math.ceil(Math.log(1 - confidence) / Math.log(1 - r)));
}

/** The copies of a chromosome a target asks for, as alleles of interest. */
function wants(target: Genotype, options: SchemeOptions): string[][][] {
  return target.map((pair) => [followed(pair[0], options), followed(pair[1], options)]);
}

/** How many of a target's copies a genotype already satisfies. */
function progress(genotype: Genotype, target: Genotype, options: SchemeOptions): number {
  const asked = wants(target, options);
  let done = 0;
  for (let i = 0; i < 4; i += 1) {
    const need = asked[i] ?? [];
    const pair = genotype[i] ?? ['+', '+'];
    const has = [followed(pair[0], options), followed(pair[1], options)];
    const fits = (a: number, b: number) =>
      (need[0] ?? []).every((x) => (has[a] ?? []).includes(x)) &&
      (need[1] ?? []).every((x) => (has[b] ?? []).includes(x));
    // The copies are not ordered, so either way round counts.
    const straight =
      (fits(0, 1) ? 2 : 0) || ((need[0] ?? []).every((x) => has[0]?.includes(x)) ? 1 : 0);
    const swapped =
      (fits(1, 0) ? 2 : 0) || ((need[0] ?? []).every((x) => has[1]?.includes(x)) ? 1 : 0);
    const asks = (need[0]?.length ?? 0) > 0 || (need[1]?.length ?? 0) > 0 ? 2 : 0;
    done += asks === 0 ? 0 : Math.max(straight, swapped);
  }
  return done;
}

/** The copies a target asks for altogether: a scheme is finished at this score. */
function total(target: Genotype, options: SchemeOptions): number {
  return wants(target, options).reduce(
    (sum, pair) => sum + ((pair[0]?.length ?? 0) > 0 || (pair[1]?.length ?? 0) > 0 ? 2 : 0),
    0,
  );
}

/**
 * What a genotype carries that the finished line should not: balancers and
 * lethals the target does not write. A scheme is only done once these are
 * crossed out, which is what makes the engine route a lethal through a
 * balancer and then drop both.
 */
function unwanted(genotype: Genotype, target: Genotype, options: SchemeOptions): string[] {
  const markers = options.markers ?? DEFAULT_MARKERS;
  const lethal = (options.lethal ?? []).map((l) => l.trim());
  const shed = (a: string) =>
    markerOf(a, markers)?.balancer === true || /^l\(/.test(a) || lethal.includes(a);
  const kept = new Set(
    target.flatMap((pair) => pair.flatMap((copy) => alleles(copy))).filter(shed),
  );
  return genotype
    .flatMap((pair) => pair.flatMap((copy) => alleles(copy)))
    .filter((a) => shed(a) && !kept.has(a));
}

/** Where two classes of progeny differ, as alleles one carries and the other does not. */
function differingAlleles(a: Genotype, b: Genotype, options: SchemeOptions): string[] {
  const found = new Set<string>();
  const on = (g: Genotype, i: number) => {
    const pair = g[i] ?? (['+', '+'] as Pair);
    return new Set([...meaningful(pair[0], options), ...meaningful(pair[1], options)]);
  };
  for (let i = 0; i < 4; i += 1) {
    const mine = on(a, i);
    const theirs = on(b, i);
    for (const x of mine) if (!theirs.has(x)) found.add(x);
    for (const x of theirs) if (!mine.has(x)) found.add(x);
    // Same allele, different dose: a/a against a/+.
    const dose = (g: Genotype) =>
      (g[i] ?? (['+', '+'] as Pair))[0] === (g[i] ?? (['+', '+'] as Pair))[1];
    if (mine.size > 0 && theirs.size > 0 && dose(a) !== dose(b)) for (const x of mine) found.add(x);
  }
  return [...found];
}

/**
 * What to keep at a step: the markers that pick the class out, the markers
 * its siblings show, and, where sight cannot tell them apart, the PCR or
 * progeny test that can.
 */
export /** Up to two sibling genotypes, then a count, so the sentence stays readable. */
function siblings(twins: readonly Progeny[]): string {
  const shown = twins.slice(0, 2).map((t) => written(t.genotype));
  const more = twins.length - shown.length;
  return more > 0 ? `${shown.join(' or ')} and ${String(more)} more like them` : shown.join(' or ');
}

function selectionFor(
  wanted: Progeny,
  all: readonly Progeny[],
  options: SchemeOptions = {},
): Selection {
  const signature = (p: Progeny) => `${p.sex}|${[...p.markers].sort().join(',')}`;
  const twins = all.filter(
    (p) =>
      p !== wanted &&
      signature(p) === signature(wanted) &&
      formatGenotype(p.genotype) !== formatGenotype(wanted.genotype),
  );
  const others = new Set(all.filter((p) => p.sex === wanted.sex).flatMap((p) => p.markers));
  const discard = [...others].filter((m) => !wanted.markers.includes(m));
  const differing = twins.flatMap((t) => differingAlleles(wanted.genotype, t.genotype, options));
  // A class that differs from its twin only by the dose of an allele it
  // carries can be told apart by its progeny; anything else wants PCR.
  const carries = new Set(
    wanted.genotype.flatMap((pair) => pair.flatMap((copy) => meaningful(copy, options))),
  );
  const sameAllele = twins.every((t) =>
    differingAlleles(wanted.genotype, t.genotype, options).every((x) => carries.has(x)),
  );
  const unique = [...new Set(differing)];
  return {
    keep: wanted.markers,
    discard,
    sex: wanted.sex,
    bothSexes: false,
    virgins: false,
    bySight: twins.length === 0,
    confirm:
      twins.length === 0
        ? null
        : sameAllele
          ? {
              kind: 'progeny test',
              alleles: unique,
              why: `Both classes carry ${unique.join(' and ')}; only the dose differs, so no marker separates ${written(wanted.genotype)} from ${siblings(twins)}. Set up single pairs and keep the vials whose progeny are all alike.`,
              perLine: 1,
            }
          : {
              kind: 'PCR',
              alleles: unique,
              why: `${unique.join(' and ')} carries no marker that can be seen here, so ${wanted.markers.length > 0 ? wanted.markers.join(', ') : 'the markers scored'} cannot tell ${written(wanted.genotype)} from ${siblings(twins)}. PCR the candidates.`,
              perLine: 4,
            },
  };
}

/** Days from setting a cross up to having its progeny in hand. */
function generationDays(options: SchemeOptions): number {
  const timings = options.timings ?? DEFAULT_TIMINGS;
  const timing = timings[nearestTemperature(options.temperature ?? 25)];
  return timing.hatch + 4;
}

/** What to know about a cross beyond the markers: the X, and recombination. */
function stepNotes(
  mother: SchemeSource,
  father: SchemeSource,
  result: ReturnType<typeof cross>,
  options: SchemeOptions,
): string[] {
  const notes = [...result.notes];
  const motherX =
    carried([mother.genotype[0], ['+', '+'], ['+', '+'], ['+', '+']], options)[0] ?? [];
  const fatherX = followed(father.genotype[0][0], options);
  const onlyHis = fatherX.filter((a) => !motherX.includes(a));
  if (onlyHis.length > 0) {
    notes.push(
      `Sons take their only X from their mother, so ${onlyHis.join(' and ')} on the father's X reaches daughters only.`,
    );
  }
  const homozygous = mother.genotype[0][0] === mother.genotype[0][1] && motherX.length > 0;
  if (homozygous && fatherX.length > 0 && motherX.some((a) => fatherX.includes(a))) {
    notes.push(
      `Both parents hand over ${motherX.join(' and ')} on the X, so every daughter is homozygous for it and there is nothing to score on the X.`,
    );
  } else if (homozygous) {
    notes.push(
      `The mother is homozygous for ${motherX.join(' and ')}, so every son and daughter carries it without scoring.`,
    );
  }
  return notes;
}

/**
 * The same class in the other sex, where one key picks out both: the
 * autosomes match and the markers read the same, so virgins and their
 * brothers can be kept together for a sib-cross.
 */
function brotherOf(keep: Progeny, all: readonly Progeny[]): Progeny | null {
  const key = (p: Progeny) =>
    `${formatPair(p.genotype[1])}|${formatPair(p.genotype[2])}|${formatPair(p.genotype[3])}|${[...p.markers].sort().join(',')}`;
  const found = all.find((p) => p.sex !== keep.sex && key(p) === key(keep));
  if (!found) return null;
  // He is only worth keeping if the same markers pick him out from his own
  // brothers; otherwise the key says nothing about him.
  const twin = all.find(
    (p) =>
      p !== found &&
      p.sex === found.sex &&
      [...p.markers].sort().join(',') === [...found.markers].sort().join(',') &&
      formatGenotype(p.genotype) !== formatGenotype(found.genotype),
  );
  return twin ? null : found;
}

function sourceFromProgeny(keep: Progeny, label: string): SchemeSource {
  return {
    label,
    genotype: keep.genotype,
    from: label,
    sex: keep.sex,
  };
}

interface Candidate {
  sources: SchemeSource[];
  steps: SchemeStep[];
  /** Target copies already satisfied: a step may not go backwards. */
  reach: number;
  /** How promising the state is: copies gained, less balancers still to shed. */
  score: number;
  reached: boolean;
}

/** A state's sources written out, so two alike states are explored once. */
function stateKey(sources: readonly SchemeSource[]): string {
  return [...sources.map((s) => `${s.sex ?? 'both'}:${formatGenotype(s.genotype)}`)]
    .sort()
    .join('|');
}

/** Stocks that can take part: ones carrying a target allele, a balancer or a marker. */
function candidateStocks(
  stocks: readonly { name: string; genotype: string; lethal?: readonly string[] }[],
  target: Genotype,
  options: SchemeOptions,
): SchemeSource[] {
  const markers = options.markers ?? DEFAULT_MARKERS;
  const asked = new Set(wants(target, options).flat(2));
  const avoid = new Set((options.avoid ?? []).map((a) => a.toLowerCase()));
  const prefer = new Set((options.prefer ?? []).map((a) => a.toLowerCase()));
  const useful = stocks
    .filter((s) => s.genotype.trim() !== '' && !avoid.has(s.name.toLowerCase()))
    .map((s) => ({ stock: s, genotype: parseGenotype(s.genotype) }))
    .map(({ stock, genotype }) => {
      const mine = new Set(carried(genotype, options).flat());
      const hits = [...asked].filter((a) => mine.has(a)).length;
      const balancers = unwanted(genotype, parseGenotype(''), options).length;
      const marked = genotype
        .flatMap((pair) => pair.flatMap((c) => alleles(c)))
        .filter((a) => markerOf(a, markers) !== null).length;
      return { stock, genotype, hits, balancers, marked };
    })
    .filter((s) => s.hits > 0 || s.balancers > 0 || s.marked > 0)
    .sort(
      (a, b) =>
        Number(prefer.has(b.stock.name.toLowerCase())) -
          Number(prefer.has(a.stock.name.toLowerCase())) ||
        b.hits - a.hits ||
        b.balancers - a.balancers ||
        a.stock.name.localeCompare(b.stock.name),
    );
  // Every stock that carries something wanted, and the two best marker stocks.
  const carrying = useful.filter((s) => s.hits > 0);
  const tools = useful.filter((s) => s.hits === 0).slice(0, 2);
  return [...carrying, ...tools]
    .slice(0, 8)
    .map(({ stock, genotype }) => ({ label: stock.name, stock: stock.name, genotype, sex: null }));
}

/** Generations a blind recombination screen adds once the trans female is in hand. */
const SCREEN_GENERATIONS = 4;

/** Target copies asking for two alleles that no stock carries together. */
function screensNeeded(
  target: Genotype,
  sources: readonly SchemeSource[],
  options: SchemeOptions,
): RecombinationScreen[] {
  const rate = Math.min(Math.max(options.recombinationRate ?? 0.1, 0.0005), 0.5);
  const screens: RecombinationScreen[] = [];
  const asked = wants(target, options);
  for (let i = 0; i < 4; i += 1) {
    const need = [...new Set((asked[i] ?? []).flat())];
    if (need.length < 2) continue;
    const together = sources.some((s) =>
      (s.genotype[i] ?? ['+', '+']).some((copy) => {
        const has = followed(copy, options);
        return need.every((x) => has.includes(x));
      }),
    );
    if (together) continue;
    const name = CHROMOSOMES[i] ?? '';
    const pair: [string, string] = [need[0] ?? '', need[1] ?? ''];
    screens.push({
      chromosome: name,
      alleles: pair,
      rate,
      lines: linesToScreen(rate),
      generations: SCREEN_GENERATIONS,
      note:
        `${pair[0]} and ${pair[1]} both sit on ${name === 'X' ? 'the X' : `chromosome ${name}`}, so they cannot assort. ` +
        `Make a female carrying one on each copy, cross her to a balancer stock through her sons' generation, and establish single lines over the balancer. ` +
        `Neither insertion carries a marker that shows which copy a line kept, so the screen is blind: PCR each line for both. ` +
        `At ${String(Math.round(rate * 100))}% recombination, screen about ${String(linesToScreen(rate))} lines for a 95% chance of one recombinant.`,
    });
  }
  return screens;
}

/** The target the search aims at: a chromosome to be recombined is wanted in trans. */
function searchTarget(
  target: Genotype,
  screens: readonly RecombinationScreen[],
  options: SchemeOptions,
): Genotype {
  if (screens.length === 0) return target;
  const asked = wants(target, options);
  return target.map((pair, i): Pair => {
    const name = CHROMOSOMES[i] ?? '';
    const screen = screens.find((s) => s.chromosome === name);
    if (!screen) return pair;
    const need = [...new Set((asked[i] ?? []).flat())];
    // One allele on each copy: as far as crossing alone can get.
    return [need[0] ?? '+', need.slice(1).join(' ') || '+'];
  }) as unknown as Genotype;
}

function finish(
  steps: readonly SchemeStep[],
  target: Genotype,
  screens: readonly RecombinationScreen[],
  options: SchemeOptions,
  notes: readonly string[],
): Scheme {
  const perGeneration = generationDays(options);
  // Screens on different chromosomes run alongside each other; two on one
  // chromosome have to follow each other.
  const extra = screens.length > 0 ? SCREEN_GENERATIONS : 0;
  const generations = steps.length + extra;
  return {
    target,
    generations,
    steps: [...steps],
    recombination: [...screens],
    confirmations: steps.filter((s) => s.selection.confirm !== null).length,
    days: generations * perGeneration,
    missing: [],
    notes: [...notes],
    alternatives: [],
  };
}

/**
 * Routes from the stocks given to a target genotype. A breadth-first search,
 * generation by generation, over crosses of stocks and classes kept from
 * earlier steps; each cross is worked out with `cross()`. The shortest route
 * that can be scored by sight comes first, with the others as alternatives.
 */
export function designScheme(
  target: Genotype | string,
  stocks: readonly { name: string; genotype: string; lethal?: readonly string[] }[],
  options: SchemeOptions = {},
): SchemeResult {
  const markers = options.markers ?? DEFAULT_MARKERS;
  // Every stock's own lethal alleles count throughout: a lethal is shed, not
  // followed, so it must be known before the target is read.
  const opts: SchemeOptions = {
    ...options,
    lethal: [...(options.lethal ?? []), ...stocks.flatMap((s) => s.lethal ?? [])],
  };
  const want = typeof target === 'string' ? parseGenotype(target) : target;
  const asked = [...new Set(wants(want, opts).flat(2))];
  if (asked.length === 0)
    return { reason: 'Write a target genotype with at least one allele to follow.' };

  const sources = candidateStocks(stocks, want, opts);
  const have = new Set(sources.flatMap((s) => carried(s.genotype, opts).flat()));
  const missing = asked.filter((a) => !have.has(a));
  if (missing.length > 0)
    return {
      reason: `No stock in the collection carries ${missing.join(' or ')}. Order ${missing.length > 1 ? 'these' : 'it'} or add the stock, then design the scheme again.`,
    };

  const screens = screensNeeded(want, sources, opts);
  const aim = searchTarget(want, screens, opts);
  const goal = total(aim, opts);
  const crossOptions = { markers, lethal: opts.lethal ?? [] };
  const maxGenerations = Math.min(Math.max(options.maxGenerations ?? 6, 1), 8);
  const perGeneration = generationDays(opts);

  const bestStart = Math.max(...sources.map((s) => progress(s.genotype, aim, opts)));
  let states: Candidate[] = [
    { sources, steps: [], reach: bestStart, score: bestStart * 10, reached: false },
  ];
  const done: Candidate[] = [];
  const seen = new Set<string>([stateKey(sources)]);

  for (let generation = 1; generation <= maxGenerations && done.length < 4; generation += 1) {
    const label = `G${String(generation)}`;
    const children: Candidate[] = [];
    for (const state of states) {
      for (const mother of state.sources.filter((s) => s.sex !== 'male')) {
        for (const father of state.sources.filter((s) => s.sex !== 'female')) {
          const result = cross(mother.genotype, father.genotype, crossOptions);
          const notes = stepNotes(mother, father, result, opts);
          for (const keep of result.progeny) {
            const reach = progress(keep.genotype, aim, opts);
            if (reach < state.reach) continue;
            // A cross that gains nothing and gives back a parent's own
            // genotype is a wasted generation.
            const same = formatGenotype(keep.genotype);
            if (
              reach === state.reach &&
              (mother.label === father.label ||
                state.sources.some((s) => formatGenotype(s.genotype) === same))
            )
              continue;
            const spare = unwanted(keep.genotype, aim, opts).length;
            const selection = selectionFor(keep, result.progeny, opts);
            const step: SchemeStep = {
              label,
              title: `${mother.label} virgins × ${father.label} males`,
              mothers: { ...mother, sex: 'female' },
              fathers: { ...father, sex: 'male' },
              keep,
              selection,
              days: perGeneration,
              notes,
            };
            const mate = brotherOf(keep, result.progeny);
            if (mate) {
              step.selection.bothSexes = true;
              step.selection.sex = null;
            }
            const next: Candidate = {
              sources: [
                ...state.sources.filter((s) => s.stock !== undefined),
                sourceFromProgeny(keep, label),
                ...(mate ? [sourceFromProgeny(mate, label)] : []),
              ],
              steps: [...state.steps, step],
              reach,
              score: reach * 10 - spare,
              reached: reach >= goal && spare === 0,
            };
            if (next.reached) {
              done.push(next);
              continue;
            }
            const key = `${String(generation)}|${stateKey(next.sources)}`;
            if (seen.has(key)) continue;
            seen.add(key);
            children.push(next);
          }
        }
      }
    }
    if (children.length === 0) break;
    children.sort(
      (a, b) =>
        b.score - a.score ||
        a.steps.filter((s) => s.selection.confirm !== null).length -
          b.steps.filter((s) => s.selection.confirm !== null).length ||
        stateKey(a.sources).localeCompare(stateKey(b.sources)),
    );
    states = children.slice(0, 12);
  }

  if (done.length === 0) {
    const close =
      screens.length > 0 ? ' The chromosome that needs recombining may be the obstacle.' : '';
    return {
      reason: `No route to ${formatGenotype(want)} in ${String(maxGenerations)} generations from these stocks.${close} Try a longer search, or add a balancer stock for the chromosome the target needs.`,
    };
  }

  // Each class a step keeps becomes the next step's mother, so say which
  // of them have to be collected as virgins.
  // A state's steps are shared with every route grown from it, so each route
  // gets its own copies before anything is written on them.
  for (const candidate of done) {
    candidate.steps = candidate.steps.map((step) => ({
      ...step,
      selection: { ...step.selection },
      notes: [...step.notes],
    }));
    candidate.steps.forEach((step, i) => {
      const next = candidate.steps[i + 1];
      step.selection.virgins = next?.mothers.from === step.label;
    });
  }
  // A route that can be scored by sight is worth a generation or two: a
  // blind screen costs single pairs, PCR and the vials that come back empty.
  // A progeny test is cheaper than PCR, and testing one allele cheaper than
  // testing two.
  const blind = (c: Candidate) =>
    c.steps.reduce((cost, step) => {
      const confirm = step.selection.confirm;
      if (!confirm) return cost;
      return cost + (confirm.kind === 'progeny test' ? 2 : 3) + confirm.alleles.length;
    }, 0);
  done.sort((a, b) => blind(a) - blind(b) || a.steps.length - b.steps.length);
  const notes: string[] = [];
  if (screens.length > 1)
    notes.push(
      'Screens on different chromosomes run alongside each other; two on one chromosome have to follow each other, which doubles the generations they add.',
    );
  const routes = done.slice(0, 4).map((c) => finish(c.steps, want, screens, opts, notes));
  const best = routes[0];
  if (!best) return { reason: 'No route found.' };
  return { ...best, alternatives: routes.slice(1) };
}

/** A line the guide can combine: a stock, as Fly room keeps it. */
export interface LineInput {
  name: string;
  genotype: string;
  /** Alleles that kill in two copies. */
  lethal?: readonly string[];
  /** What its transgenes show, such as `w+mC`. */
  marks?: readonly string[];
}

export interface ChromosomeShare {
  /** `X`, `2`, `3` or `4`. */
  chromosome: string;
  fromA: string[];
  fromB: string[];
  /** Both lines put something here, so the two cannot assort. */
  clash: boolean;
}

export interface Combination {
  a: LineInput;
  b: LineInput;
  /** A line homozygous for everything both carry. */
  target: Genotype;
  chromosomes: ChromosomeShare[];
  route: 'assortment' | 'recombination';
  why: string;
  /** Which line has to be the mother, when it matters. */
  reverse: { mother: string; why: string } | null;
  /** Markers both lines carry, so the marker cannot tell them apart. */
  ambiguous: string[];
  notes: string[];
  scheme: SchemeResult;
}

/**
 * Whether two lines can be put together by assortment or need recombining,
 * and the route either way. The target is a line homozygous for everything
 * the two carry.
 */
export function combine(
  a: LineInput,
  b: LineInput,
  stocks: readonly LineInput[] = [],
  options: SchemeOptions = {},
): Combination {
  const opts: SchemeOptions = {
    ...options,
    lethal: [...(options.lethal ?? []), ...(a.lethal ?? []), ...(b.lethal ?? [])],
  };
  const ga = parseGenotype(a.genotype);
  const gb = parseGenotype(b.genotype);
  const mineA = carried(ga, opts);
  const mineB = carried(gb, opts);
  const chromosomes: ChromosomeShare[] = CHROMOSOMES.map((name, i) => {
    const fromA = mineA[i] ?? [];
    const fromB = mineB[i] ?? [];
    return { chromosome: name, fromA, fromB, clash: fromA.length > 0 && fromB.length > 0 };
  });

  const target = chromosomes.map((c): Pair => {
    const both = [...new Set([...c.fromA, ...c.fromB])];
    const copy = both.length > 0 ? both.join(' ') : '+';
    return [copy, copy];
  }) as unknown as Genotype;

  const clashes = chromosomes.filter((c) => c.clash);
  const route = clashes.length > 0 ? 'recombination' : 'assortment';
  const places = (which: 'fromA' | 'fromB') =>
    chromosomes
      .filter((c) => c[which].length > 0)
      .map((c) => (c.chromosome === 'X' ? 'the X' : `chromosome ${c.chromosome}`))
      .join(' and ');
  const where = [
    places('fromA') === '' ? '' : `${a.name} on ${places('fromA')}`,
    places('fromB') === '' ? '' : `${b.name} on ${places('fromB')}`,
  ].filter((p) => p !== '');
  const why =
    route === 'assortment'
      ? `Nothing to recombine: ${where.join(', ')}. The two assort independently, so crossing alone puts them together.`
      : `${clashes
          .map(
            (c) =>
              `${c.fromA.join(' and ')} and ${c.fromB.join(' and ')} both sit on ${c.chromosome === 'X' ? 'the X' : `chromosome ${c.chromosome}`}`,
          )
          .join(
            '; ',
          )}. Independent assortment cannot put them on one copy, so this needs a recombination screen.`;

  // An allele on the X reaches sons only through their mother, so the line
  // carrying it has to supply the virgins.
  const xA = chromosomes[0]?.fromA ?? [];
  const xB = chromosomes[0]?.fromB ?? [];
  const reverse =
    xA.length > 0 && xB.length === 0
      ? {
          mother: a.name,
          why: `${xA.join(' and ')} is X-linked. Sons take their only X from their mother, so cross ${a.name} virgins to ${b.name} males. The other way round, no son carries it.`,
        }
      : xB.length > 0 && xA.length === 0
        ? {
            mother: b.name,
            why: `${xB.join(' and ')} is X-linked. Sons take their only X from their mother, so cross ${b.name} virgins to ${a.name} males. The other way round, no son carries it.`,
          }
        : null;

  const marksA = new Set((a.marks ?? []).map((m) => m.trim()).filter((m) => m !== ''));
  const ambiguous = (b.marks ?? []).map((m) => m.trim()).filter((m) => m !== '' && marksA.has(m));
  const notes: string[] = [];
  if (ambiguous.length > 0)
    notes.push(
      `Both lines are marked ${ambiguous.join(' and ')}, so that marker says only that at least one of them is present, never which. Score the balancers instead and confirm by PCR.`,
    );
  if (route === 'assortment' && clashes.length === 0 && (xA.length > 0 || xB.length > 0))
    notes.push(
      'Once the X-linked allele is homozygous, every fly in the line carries it, so any marker it brings stops telling the autosomes apart.',
    );

  const collection = [a, b, ...stocks.filter((s) => s.name !== a.name && s.name !== b.name)];
  const scheme = designScheme(target, collection, opts);
  return { a, b, target, chromosomes, route, why, reverse, ambiguous, notes, scheme };
}

/** A scheme written out as lines of plain text, for Morgan and for notes. */
export function describeScheme(scheme: Scheme): string {
  const lines = [
    `Target: ${formatGenotype(scheme.target)}`,
    `${String(scheme.generations)} generations, about ${String(Math.round(scheme.days / 7))} weeks.`,
  ];
  for (const step of scheme.steps) {
    const s = step.selection;
    const key = [
      s.keep.length > 0 ? `keep ${s.keep.join(', ')}` : 'no marker to keep',
      s.discard.length > 0 ? `not ${s.discard.join(', ')}` : '',
      s.bothSexes
        ? s.virgins
          ? 'virgin females and their brothers'
          : 'both sexes'
        : s.sex === 'female'
          ? s.virgins
            ? 'virgin females'
            : 'females'
          : 'males',
    ]
      .filter((p) => p !== '')
      .join('; ');
    lines.push(
      '',
      `${step.label}. ${step.title}`,
      `  Keep: ${written(step.keep.genotype)}`,
      `  Score: ${key}`,
    );
    if (s.confirm) lines.push(`  ${s.confirm.kind}: ${s.confirm.why}`);
    for (const note of step.notes) lines.push(`  Note: ${note}`);
  }
  for (const screen of scheme.recombination) lines.push('', `Recombination: ${screen.note}`);
  for (const note of scheme.notes) lines.push('', note);
  return lines.join('\n');
}
