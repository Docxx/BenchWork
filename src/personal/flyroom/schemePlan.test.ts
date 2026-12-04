import { designScheme, isScheme, type Scheme } from './scheme';
import { planFromScheme, reasonFor } from './schemePlan';
import { readLine, scheduleLine } from './lines';

const STOCKS = [
  { name: 'BL 58987', genotype: 'y w P{UAS-Tl.10b}11', marks: ['w+mC'] },
  { name: 'BL 30917', genotype: 'y w ; UAS-PGRP-LC.a', marks: ['w+mC'] },
  { name: 'BL 9459', genotype: 'w ; UAS-Rel.His6 ; l(3)*/TM3', marks: ['w+mC'] },
  { name: 'Bal', genotype: '+ ; Sco/CyO ; TM3/TM6' },
];

const found = (target: string): Scheme => {
  const result = designScheme(target, STOCKS);
  if (!isScheme(result)) throw new Error(result.reason);
  return result;
};

describe('a scheme saved as a line plan', () => {
  it('makes one step per generation, plus a step to bank the line', () => {
    const scheme = found('P{UAS-Tl.10b}11 ; UAS-PGRP-LC.a');
    const plan = planFromScheme(scheme, 'Tl.10b ; LC.a', '2026-12-08');
    expect(plan.name).toBe('Tl.10b ; LC.a');
    expect(plan.steps).toHaveLength(scheme.steps.length + 1);
    expect(plan.steps.at(-1)?.title).toBe('Bank the finished line');
    expect(plan.steps[0]?.title).toContain('G1');
    expect(plan.steps[0]?.collections.map((c) => c.group)).toEqual(['Virgin females', 'Males']);
  });

  it('writes the parents so the line guide can work the cross out again', () => {
    const plan = planFromScheme(found('P{UAS-Tl.10b}11 ; UAS-PGRP-LC.a'), 'L', '2026-12-08');
    const first = plan.steps[0]?.collections[0];
    // A stock is named with its genotype in brackets, which `stepCross` reads.
    expect(first?.source).toMatch(/^BL \d+ \(.+\)$/);
    // A later step takes its parents from an earlier one.
    const later = plan.steps[1]?.collections.map((c) => c.source).join(' ');
    expect(later).toContain('F1 of G1');
  });

  it('puts the selection key and the confirmation in the reason', () => {
    const scheme = found('P{UAS-Tl.10b}11 ; UAS-Rel.His6');
    const sb = scheme.steps.find((s) => s.selection.keep.includes('Sb'));
    expect(sb && reasonFor(sb, 'fathers')).toContain('Sb');
    const blind = scheme.steps.find((s) => s.selection.confirm !== null);
    expect(blind && reasonFor(blind, 'mothers')).toMatch(/progeny test|PCR/);
  });

  it('adds a step for a blind recombination screen, with the lines to screen', () => {
    const result = designScheme('+ ; UAS-PGRP-LC.a UAS-Rel.His6', STOCKS);
    if (!isScheme(result)) throw new Error(result.reason);
    const plan = planFromScheme(result, 'Recombined', '2026-12-08');
    const screen = plan.steps.find((s) => s.title.includes('Recombination screen'));
    expect(screen).toBeDefined();
    expect(screen?.collections.at(-1)?.count).toBe(String(result.recombination[0]?.lines));
    expect(screen?.collections.at(-1)?.reason).toContain('PCR each line');
  });

  it('is a plan the rest of Fly room can read and schedule', () => {
    const plan = planFromScheme(found('P{UAS-Tl.10b}11 ; UAS-PGRP-LC.a'), 'L', '2026-12-08');
    const saved = readLine('Fly room/Transgenic lines/L.flyline.yaml', { ...plan });

    expect(saved.name).toBe('L');
    expect(saved.steps).toHaveLength(plan.steps.length);
    const dates = scheduleLine(saved);
    expect(dates[0]?.start).toBe('2026-12-08');
    expect(dates.at(-1)?.end).not.toBe('2026-12-08');
  });
});
