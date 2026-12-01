import { isShortCode } from '@core/api';
import { crossLabelDesign, crossLabelRow } from './crossLabel';
import { DEFAULT_MARKERS } from './genetics';
import { crossesForStep } from './lineCrosses';
import type { SavedLine } from './lines';
import { readCross, type Stock } from './records';

const STOCKS = [
  { name: 'BL 36559', number: '36559', genotype: 'Drs-GFP ; Dif[1] cn bw' },
  { name: 'BL 55706', number: '55706', genotype: 'y w ; DptA-mCherry' },
] as Stock[];

const PLAN: SavedLine = {
  path: 'Fly room/Transgenic lines/Double reporter.flyline.yaml',
  name: 'Double reporter',
  start: '2026-11-24',
  steps: [
    {
      id: 'g1',
      title: 'G1 · BL 36559 virgins × BL 55706 males',
      days: 14,
      done: true,
      completedOn: '2026-12-01',
      collections: [
        { id: 'a', group: 'Virgin females', count: '20', source: 'BL 36559', reason: '' },
        { id: 'b', group: 'Males', count: '12', source: 'BL 55706', reason: '' },
      ],
    },
    {
      id: 'g2',
      title: 'G2 · F1 sib-cross',
      days: 14,
      done: false,
      collections: [
        { id: 'c', group: 'Virgin females', count: '20', source: 'F1 of G1', reason: '' },
        { id: 'd', group: 'Males', count: '15', source: 'F1 of G1', reason: '' },
      ],
    },
  ],
};

const SETUP = { vials: 2, temperature: 25, setUp: '2026-12-01' };

describe('crosses from a completed line step', () => {
  it('makes one cross per vial, with the parents linked to their stocks', () => {
    const made = crossesForStep(PLAN, 0, SETUP, STOCKS, DEFAULT_MARKERS, []);
    expect(made.map((c) => c.name)).toEqual([
      'G1 Double reporter vial 1',
      'G1 Double reporter vial 2',
    ]);
    expect(made[0]?.data).toMatchObject({
      mother: '[[BL 36559]]',
      motherGenotype: 'Drs-GFP ; Dif[1] cn bw',
      father: '[[BL 55706]]',
      fatherGenotype: 'y w ; DptA-mCherry',
      setUp: '2026-12-01',
      temperature: 25,
      status: 'Set up',
      lineStep: 'g1',
      purpose: 'G1 · BL 36559 virgins × BL 55706 males',
      notes: 'From the line plan [[Double reporter]], step 1.',
    });
    const codes = made.map((c) => String(c.data['code']));
    expect(codes.every(isShortCode)).toBe(true);
    expect(new Set(codes).size).toBe(2);
  });

  it('links an F1 cross to the cross its parents came from', () => {
    const g1 = crossesForStep(PLAN, 0, SETUP, STOCKS, DEFAULT_MARKERS, []).map((c) =>
      readCross(`Fly room/Crosses/${c.name}.flycross.yaml`, c.data),
    );
    const g2 = crossesForStep(PLAN, 1, { ...SETUP, vials: 1 }, STOCKS, DEFAULT_MARKERS, g1);
    expect(g2[0]?.data['parent']).toBe('[[G1 Double reporter vial 1]]');
    expect(g2[0]?.data['mother']).toBe('F1 of G1');
    expect(String(g2[0]?.data['motherGenotype'])).toContain('DptA-mCherry');
  });

  it('numbers more vials on from those already set up for the step', () => {
    const first = crossesForStep(PLAN, 0, SETUP, STOCKS, DEFAULT_MARKERS, []).map((c) =>
      readCross(`Fly room/Crosses/${c.name}.flycross.yaml`, c.data),
    );
    const more = crossesForStep(PLAN, 0, { ...SETUP, vials: 1 }, STOCKS, DEFAULT_MARKERS, first);
    expect(more[0]?.name).toBe('G1 Double reporter vial 3');
  });

  it('makes nothing for a step with no cross', () => {
    const plan = { ...PLAN, steps: [{ ...PLAN.steps[0], collections: [] }] } as SavedLine;
    expect(crossesForStep(plan, 0, SETUP, STOCKS, DEFAULT_MARKERS, [])).toEqual([]);
  });
});

describe('a cross label', () => {
  it('carries the cross, both genotypes, the day and temperature, and a code that opens it', () => {
    const [made] = crossesForStep(PLAN, 0, SETUP, STOCKS, DEFAULT_MARKERS, []);
    if (!made) throw new Error('No cross');
    const cross = readCross(`Fly room/Crosses/${made.name}.flycross.yaml`, made.data);
    const row = crossLabelRow(cross, 'RP', cross.code);
    expect(row).toMatchObject({
      name: 'G1 Double reporter vial 1',
      genotype: '♀ Drs-GFP; Dif[1] cn bw × ♂ y w; DptA-mCherry',
      date: '1 Dec 2026 · 25 °C',
      initials: 'RP',
      link: `benchwork://c/${cross.code}`,
    });
    const design = crossLabelDesign(row, null);
    const texts = design.elements.map((e) => e.text);
    expect(texts).toContain('{date}');
    expect(texts).not.toContain('{today}');
    expect(design.elements.find((e) => e.text === '{name}')?.fit).toBe(true);
    expect(design.elements.some((e) => e.kind === 'qr' && e.text === '{link}')).toBe(true);
  });
});
