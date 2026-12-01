/**
 * What the transgenic line guide draws for a step: the cross it sets up
 * (mothers × fathers, and the offspring that gives), and where each step
 * falls on a timeline. Genotypes come from the parents' sources: a stock in
 * Fly room (by its number or name), a genotype written in brackets after the
 * source, or "F1 of G1", worked out from that step's own cross.
 */
import {
  cross,
  DEFAULT_MARKERS,
  parseGenotype,
  type Genotype,
  type Marker,
  type Progeny,
} from './genetics';
import type { Collection, LinePlan, LineStep } from './lines';
import { scheduleLine } from './lines';
import type { Stock } from './records';

export interface Parent {
  /** As the plan writes it, such as `BL 36559` or `F1 of G1`. */
  label: string;
  genotype: Genotype | null;
}

export interface StepCross {
  mothers: Parent | null;
  fathers: Parent | null;
  /** The commonest offspring, at most three, when both genotypes are known. */
  offspring: Progeny[];
}

/** A step's short name, such as `G2` from `G2 · F1 sib-cross`. */
export function stepLabel(step: LineStep): string {
  return (step.title.split(/\s+·\s+|\s+-\s+/)[0] ?? step.title).trim();
}

/** The collections a step needs for itself, not those carried for another. */
function forStep(step: LineStep): Collection[] {
  return step.collections.filter((c) => !c.neededBy || c.neededBy === step.id);
}

const FEMALES = /female/i;
const MALES = /^males?$/i;

/** The stock a source names, by its number (`BL 36559`) or its name. */
export function stockFor(source: string, stocks: readonly Stock[]): Stock | null {
  const number = /\b(\d{3,6})\b/.exec(source)?.[1];
  if (number !== undefined) {
    const found = stocks.find((s) => s.number.replace(/\D/g, '') === number);
    if (found) return found;
  }
  const name = source
    .replace(/\(.*\)/, '')
    .trim()
    .toLowerCase();
  return stocks.find((s) => s.name.toLowerCase() === name) ?? null;
}

export function stepCross(
  plan: LinePlan,
  index: number,
  stocks: readonly Stock[],
  markers: readonly Marker[] = DEFAULT_MARKERS,
  depth = 0,
): StepCross {
  const step = plan.steps[index];
  if (!step || depth > 6) return { mothers: null, fathers: null, offspring: [] };
  const mine = forStep(step);

  const genotypeOf = (source: string, sex: 'female' | 'male'): Genotype | null => {
    const f1 = /^F1 of (.+)$/i.exec(source.trim());
    if (f1?.[1] !== undefined) {
      const from = plan.steps.findIndex(
        (s) => stepLabel(s).toLowerCase() === f1[1]?.trim().toLowerCase(),
      );
      if (from < 0 || from >= index) return null;
      const earlier = stepCross(plan, from, stocks, markers, depth + 1);
      return earlier.offspring.find((p) => p.sex === sex)?.genotype ?? null;
    }
    const stock = stockFor(source, stocks);
    if (stock && stock.genotype.trim() !== '') return parseGenotype(stock.genotype);
    const written = /\(([^()]*;[^()]*)\)/.exec(source)?.[1];
    return written !== undefined ? parseGenotype(written) : null;
  };
  const parent = (c: Collection | undefined, sex: 'female' | 'male'): Parent | null =>
    c
      ? { label: c.source.replace(/\s*\(.*\)\s*$/, '').trim(), genotype: genotypeOf(c.source, sex) }
      : null;

  const mothers = parent(
    mine.find((c) => FEMALES.test(c.group)),
    'female',
  );
  const fathers = parent(
    mine.find((c) => MALES.test(c.group.trim())),
    'male',
  );
  const offspring =
    mothers?.genotype && fathers?.genotype
      ? cross(mothers.genotype, fathers.genotype, { markers }).progeny.slice(0, 3)
      : [];
  return { mothers, fathers, offspring };
}

export interface TimelineStep {
  step: LineStep;
  label: string;
  start: string;
  end: string;
  state: 'done' | 'now' | 'later';
  /** Where it starts and how wide it is, as fractions of the whole plan. */
  left: number;
  width: number;
}

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).getTime();

/** The steps laid out along the plan's dates, with where today falls (or null). */
export function timeline(
  plan: LinePlan,
  today: string,
): { steps: TimelineStep[]; today: number | null; start: string; end: string } {
  const scheduled = scheduleLine(plan);
  const first = scheduled[0]?.start ?? plan.start;
  const last = scheduled.at(-1)?.end ?? plan.start;
  const span = Math.max(1, day(last) - day(first));
  const next = plan.steps.findIndex((s) => !s.done);
  const steps = scheduled.map(({ step, start, end }, i) => ({
    step,
    label: stepLabel(step),
    start,
    end,
    state: step.done ? ('done' as const) : i === next ? ('now' as const) : ('later' as const),
    left: (day(start) - day(first)) / span,
    width: Math.max(0, day(end) - day(start)) / span,
  }));
  const at = (day(today) - day(first)) / span;
  return { steps, today: at >= 0 && at <= 1 ? at : null, start: first, end: last };
}
