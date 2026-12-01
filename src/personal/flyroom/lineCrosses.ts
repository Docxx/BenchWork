/**
 * The crosses a completed line plan step set up: one per vial, with the
 * parents (linked to their stocks where Fly room has them), the day and the
 * temperature, the step and plan they came from, and the cross the parents
 * came from when they are an earlier step's F1.
 */
import { newShortCode } from '@core/api';
import { formatGenotype, type Marker } from './genetics';
import { stepCross, stepLabel, stockFor } from './lineGuideData';
import type { SavedLine } from './lines';
import type { Cross, Stock } from './records';

export interface VialSetup {
  vials: number;
  temperature: number;
  /** `YYYY-MM-DD`. */
  setUp: string;
}

export interface NewCross {
  name: string;
  data: Record<string, unknown>;
}

/** A genotype as written on a cross: wild-type chromosomes at the end left off. */
function written(genotype: Parameters<typeof formatGenotype>[0]): string {
  return formatGenotype(genotype).replace(/(\s;\s\+)+$/, '');
}

/** The plan's record name, as a `[[link]]` finds it. */
function planName(plan: SavedLine): string {
  return (plan.path.split('/').pop() ?? plan.path).replace(/\.flyline\.yaml$/i, '');
}

export function crossesForStep(
  plan: SavedLine,
  index: number,
  setup: VialSetup,
  stocks: readonly Stock[],
  markers: readonly Marker[],
  existing: readonly Cross[],
): NewCross[] {
  const step = plan.steps[index];
  if (!step) return [];
  const cross = stepCross(plan, index, stocks, markers);
  if (!cross.mothers && !cross.fathers) return [];
  const mine = step.collections.filter((c) => !c.neededBy || c.neededBy === step.id);
  const sourceOf = (female: boolean) =>
    mine.find((c) => (female ? /female/i : /^males?$/i).test(c.group.trim()))?.source ?? '';

  /** `[[stock]]` when Fly room has it, or the source as written. */
  const parent = (female: boolean) => {
    const source = sourceOf(female);
    const stock = stockFor(source, stocks);
    return stock ? `[[${stock.name}]]` : source.replace(/\s*\(.*\)\s*$/, '').trim();
  };
  /** The first cross of an earlier step the parents are the F1 of. */
  const from = /^F1 of (.+)$/i.exec(sourceOf(true).trim() || sourceOf(false).trim())?.[1];
  const earlier = from
    ? plan.steps.find((s) => stepLabel(s).toLowerCase() === from.trim().toLowerCase())
    : undefined;
  const parentCross = earlier
    ? existing
        .filter((c) => c.lineStep === earlier.id)
        .sort((a, b) => a.name.localeCompare(b.name))[0]
    : undefined;

  const vials = Math.max(1, Math.min(50, Math.floor(setup.vials)));
  const base = `${stepLabel(step)} ${plan.name || planName(plan)}`;
  // Vials carry on from those already set up for this step.
  const before = existing.filter((c) => c.lineStep === step.id).length;
  return Array.from({ length: vials }, (_, i) => ({
    name: `${base} vial ${String(before + i + 1)}`,
    data: {
      mother: parent(true),
      motherGenotype: cross.mothers?.genotype ? written(cross.mothers.genotype) : '',
      father: parent(false),
      fatherGenotype: cross.fathers?.genotype ? written(cross.fathers.genotype) : '',
      setUp: setup.setUp,
      temperature: setup.temperature,
      status: 'Set up',
      parent: parentCross ? `[[${parentCross.name}]]` : '',
      purpose: step.title,
      notes: `From the line plan [[${planName(plan)}]], step ${String(index + 1)}.`,
      lineStep: step.id,
      code: newShortCode(),
    },
  }));
}
