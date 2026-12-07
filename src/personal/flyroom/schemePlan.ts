/**
 * A scheme saved as a transgenic line plan, so it is tracked like any other
 * plan: one step per generation, with the flies to collect, where they come
 * from, and the selection key and any PCR written into the reason, which is
 * what the line guide shows at the bench.
 */
import { formatGenotype } from './genetics';
import type { Collection, LinePlan, LineStep } from './lines';
import { written, type Scheme, type SchemeStep } from './scheme';

/** How the plan writes a step's parents, so `lineGuideData` can read them back. */
function sourceText(step: SchemeStep, which: 'mothers' | 'fathers'): string {
  const parent = step[which];
  if (parent.stock !== undefined) return `${parent.stock} (${written(parent.genotype)})`;
  return parent.from !== undefined ? `F1 of ${parent.from}` : written(parent.genotype);
}

/** The selection key and any confirmation, in a sentence for the bench. */
export function reasonFor(step: SchemeStep, which: 'mothers' | 'fathers'): string {
  const s = step.selection;
  const parent = step[which];
  const key = [
    s.keep.length > 0 ? `keep ${s.keep.join(', ')}` : 'no marker to keep',
    s.discard.length > 0 ? `discard ${s.discard.join(', ')}` : '',
    s.bothSexes ? 'virgins and their brothers' : s.sex === 'female' ? 'females' : 'males',
  ]
    .filter((p) => p !== '')
    .join('; ');
  const parts: string[] = [
    which === 'mothers' ? `Mothers for ${step.label}, as virgins.` : `Fathers for ${step.label}.`,
  ];
  if (parent.from !== undefined) parts.push(`They are what ${parent.from} was kept for.`);
  parts.push(`From this cross keep ${written(step.keep.genotype)}: ${key}.`);
  if (s.confirm) parts.push(`${s.confirm.kind}: ${s.confirm.why}`);
  for (const note of step.notes) parts.push(note);
  return parts.join(' ');
}

/** How many flies to collect: fewer per vial once single pairs are needed. */
function count(step: SchemeStep, which: 'mothers' | 'fathers'): string {
  if (step.selection.confirm !== null) return '12';
  return which === 'mothers' ? '24' : '12';
}

function collections(step: SchemeStep): Collection[] {
  return (['mothers', 'fathers'] as const).map((which, i) => ({
    id: `${step.label.toLowerCase()}-${String(i + 1)}`,
    group: which === 'mothers' ? 'Virgin females' : 'Males',
    count: count(step, which),
    source: sourceText(step, which),
    reason: reasonFor(step, which),
    neededBy: '',
  }));
}

/** A step for the blind screen a recombination needs, written as work to do. */
function screenSteps(scheme: Scheme): LineStep[] {
  return scheme.recombination.map((screen, i) => ({
    id: `screen-${String(i + 1)}`,
    title: `R${String(i + 1)} - Recombination screen on ${screen.chromosome === 'X' ? 'the X' : `chromosome ${screen.chromosome}`}`,
    days: screen.generations * 14,
    done: false,
    collections: [
      {
        id: `screen-${String(i + 1)}-1`,
        group: 'Virgin females',
        count: '24',
        source: `${screen.alleles[0]} / ${screen.alleles[1]} females`,
        reason: screen.note,
        neededBy: '',
      },
      {
        id: `screen-${String(i + 1)}-2`,
        group: 'Mixed',
        count: String(screen.lines),
        source: 'Single lines over the balancer',
        reason: `One line per vial, ${String(screen.lines)} vials. PCR each line for both ${screen.alleles.join(' and ')}; neither shows a marker, so nothing can be scored by eye.`,
        neededBy: '',
      },
    ],
  }));
}

/** A scheme as a line plan, ready to save in Transgenic lines. */
export function planFromScheme(scheme: Scheme, name: string, start: string): LinePlan {
  const steps: LineStep[] = scheme.steps.map((step) => ({
    id: step.label.toLowerCase(),
    title: `${step.label} - ${step.mothers.label} virgins × ${step.fathers.label} males`,
    days: step.days,
    done: false,
    collections: collections(step),
  }));
  const bank: LineStep = {
    id: 'bank',
    title: 'Bank the finished line',
    days: scheme.steps[0]?.days ?? 14,
    done: false,
    collections: [
      {
        id: 'bank-1',
        group: 'Virgin females',
        count: '30',
        source: 'Finished line',
        reason: `Bank virgins before any experiment, and keep at least two backup vials. Target genotype ${formatGenotype(scheme.target)}. Confirm the line by function, not by the markers alone.`,
        neededBy: '',
      },
    ],
  };
  return {
    template: false,
    name,
    start,
    steps: [...steps, ...screenSteps(scheme), bank],
  };
}
