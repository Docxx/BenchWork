import { parseGenotype } from './genetics';
import {
  carried,
  combine,
  describeScheme,
  designScheme,
  followed,
  isScheme,
  linesToScreen,
  written,
  type Scheme,
} from './scheme';

/**
 * The stocks behind the two dual-pathway responder lines being built in the
 * fly room, so the designer has to reach the same conclusions as the plans
 * worked out by hand.
 */
const A = { name: 'BL 58987', genotype: 'y w P{UAS-Tl.10b}11', marks: ['w+mC'] };
const B = { name: 'BL 30917', genotype: 'y w ; UAS-PGRP-LC.a', marks: ['w+mC'] };
const C = { name: 'BL 9459', genotype: 'w ; UAS-Rel.His6 ; l(3)*/TM3', marks: ['w+mC'] };
const BAL = { name: 'Bal', genotype: '+ ; Sco/CyO ; TM3/TM6' };
const DRIVER = { name: 'elav-GS', genotype: 'w ; + ; elav-GS' };
const STOCKS = [A, B, C, BAL, DRIVER];

const scheme = (result: ReturnType<typeof designScheme>): Scheme => {
  if (!isScheme(result)) throw new Error(result.reason);
  return result;
};

/** The finished line, as the last step writes it. */
const finished = (found: Scheme): string => {
  const end = found.steps.at(-1);
  return end ? written(end.keep.genotype) : '';
};

describe('alleles worth following', () => {
  it('leaves out wild type, eye and body colour, markers and lethals', () => {
    expect(followed('y w P{UAS-Tl.10b}11')).toEqual(['P{UAS-Tl.10b}11']);
    expect(followed('w[1118]')).toEqual([]);
    expect(followed('Sco')).toEqual([]);
    expect(followed('CyO')).toEqual([]);
    expect(followed('l(3)*')).toEqual([]);
    expect(followed('ko', { lethal: ['ko'] })).toEqual([]);
    expect(followed('UAS-PGRP-LC.a, elav-GS')).toEqual(['UAS-PGRP-LC.a', 'elav-GS']);
  });

  it('reads what a stock carries, chromosome by chromosome', () => {
    expect(carried(parseGenotype(C.genotype))).toEqual([[], ['UAS-Rel.His6'], [], []]);
    expect(carried(parseGenotype(BAL.genotype))).toEqual([[], [], [], []]);
  });
});

describe('two lines put together', () => {
  it('sees that an X insertion and a chromosome 2 insertion assort freely', () => {
    const r = combine(A, B, STOCKS);
    expect(r.route).toBe('assortment');
    expect(r.why).toContain('assort independently');
    expect(r.chromosomes[0]?.fromA).toEqual(['P{UAS-Tl.10b}11']);
    expect(r.chromosomes[1]?.fromB).toEqual(['UAS-PGRP-LC.a']);
    expect(r.chromosomes.every((c) => !c.clash)).toBe(true);
    expect(written(r.target)).toBe('P{UAS-Tl.10b}11 ; UAS-PGRP-LC.a');
  });

  it('reverses the cross for an X-linked responder, so sons carry it too', () => {
    expect(combine(A, B, STOCKS).reverse?.mother).toBe('BL 58987');
    // The same pair the other way round still names the X-linked line.
    expect(combine(B, A, STOCKS).reverse?.mother).toBe('BL 58987');
    expect(combine(A, B, STOCKS).reverse?.why).toContain('only X from their mother');
  });

  it('says eye colour cannot tell two lines apart when both carry the same marker', () => {
    expect(combine(A, B, STOCKS).ambiguous).toEqual(['w+mC']);
    expect(combine(A, B, STOCKS).notes.join(' ')).toContain('never which');
    // One line unmarked: nothing ambiguous to warn about.
    expect(combine(A, DRIVER, STOCKS).ambiguous).toEqual([]);
  });

  it('needs a recombination screen when both insertions sit on chromosome 2', () => {
    const r = combine(B, C, STOCKS);
    expect(r.route).toBe('recombination');
    expect(r.chromosomes[1]?.clash).toBe(true);
    const found = scheme(r.scheme);
    expect(found.recombination).toHaveLength(1);
    expect(found.recombination[0]?.chromosome).toBe('2');
    expect(found.recombination[0]?.alleles).toEqual(['UAS-PGRP-LC.a', 'UAS-Rel.His6']);
    expect(found.recombination[0]?.note).toContain('blind');
    // The screen is generations on top of the crosses that make the female.
    expect(found.generations).toBeGreaterThan(found.steps.length);
  });

  it('counts the lines to screen from the recombination rate', () => {
    expect(linesToScreen(0.1)).toBe(29);
    expect(linesToScreen(0.01)).toBe(299);
    // Two insertions almost on top of each other: a screen nobody should start.
    expect(linesToScreen(0.001)).toBeGreaterThan(2000);
  });

  it('shows the cost of recombining against the cost of assorting', () => {
    const free = scheme(combine(A, B, STOCKS).scheme);
    const screened = scheme(combine(B, C, STOCKS).scheme);
    expect(screened.generations).toBeGreaterThan(free.generations);
  });
});

describe('the scheme itself', () => {
  it('uses the homozygous mother to fix the X with nothing to score', () => {
    const found = scheme(designScheme('P{UAS-Tl.10b}11 ; UAS-PGRP-LC.a', STOCKS));
    const first = found.steps[0];
    expect(first?.mothers.label).toBe('BL 58987');
    expect(first?.notes.join(' ')).toContain('homozygous for P{UAS-Tl.10b}11');
    expect(first?.selection.confirm).toBeNull();
  });

  it('keeps Stubble to throw the chromosome 3 lethal away, and never wants the lethal', () => {
    const found = scheme(designScheme('P{UAS-Tl.10b}11 ; UAS-Rel.His6', STOCKS));
    // The lethal is something to shed, so it is not in the target.
    expect(written(found.target)).not.toContain('l(3)');
    const sb = found.steps.find((s) => s.selection.keep.includes('Sb'));
    expect(sb).toBeDefined();
    expect(sb?.selection.bySight).toBe(true);
    // And it is gone from the finished line.
    expect(finished(found)).not.toContain('l(3)');
  });

  it('asks for a progeny test where only the dose of an allele differs', () => {
    const found = scheme(designScheme('P{UAS-Tl.10b}11 ; UAS-PGRP-LC.a', STOCKS));
    const last = found.steps.at(-1);
    expect(last?.selection.bySight).toBe(false);
    expect(last?.selection.confirm?.kind).toBe('progeny test');
    expect(last?.selection.confirm?.alleles).toContain('UAS-PGRP-LC.a');
  });

  it('marks the classes that have to be collected as virgins', () => {
    const found = scheme(designScheme('P{UAS-Tl.10b}11 ; UAS-PGRP-LC.a', STOCKS));
    expect(found.steps[0]?.selection.virgins).toBe(true);
    expect(found.steps.at(-1)?.selection.virgins).toBe(false);
  });

  it('leaves no balancer in the finished line', () => {
    const found = scheme(designScheme('P{UAS-Tl.10b}11 ; UAS-Rel.His6', STOCKS));
    const end = finished(found);
    for (const balancer of ['CyO', 'TM3', 'TM6', 'Sco']) expect(end).not.toContain(balancer);
  });

  it('offers other routes, the one that can be scored by sight first', () => {
    const found = scheme(designScheme('P{UAS-Tl.10b}11 ; UAS-PGRP-LC.a', STOCKS));
    expect(found.alternatives.length).toBeGreaterThan(0);
    const cost = (s: Scheme) => s.confirmations;
    for (const other of found.alternatives)
      expect(cost(found)).toBeLessThanOrEqual(cost(other) + 1);
  });

  it('says which stock is missing rather than inventing a route', () => {
    const result = designScheme('P{UAS-Tl.10b}11 ; UAS-Rel.68', [A, B, BAL]);
    expect(isScheme(result)).toBe(false);
    if (!isScheme(result)) expect(result.reason).toContain('UAS-Rel.68');
  });

  it('refuses a target with nothing to follow', () => {
    const result = designScheme('w ; CyO', STOCKS);
    expect(isScheme(result)).toBe(false);
  });

  it('writes a scheme out for notes, with the selection key at each step', () => {
    const text = describeScheme(scheme(designScheme('P{UAS-Tl.10b}11 ; UAS-PGRP-LC.a', STOCKS)));
    expect(text).toContain('G1. BL 58987 virgins × BL 30917 males');
    expect(text).toContain('Score:');
    expect(text).toContain('generations');
  });

  it('uses the temperature for how long the scheme takes', () => {
    const warm = scheme(
      designScheme('P{UAS-Tl.10b}11 ; UAS-PGRP-LC.a', STOCKS, { temperature: 29 }),
    );
    const cool = scheme(
      designScheme('P{UAS-Tl.10b}11 ; UAS-PGRP-LC.a', STOCKS, { temperature: 18 }),
    );
    expect(cool.days).toBeGreaterThan(warm.days);
  });
});
