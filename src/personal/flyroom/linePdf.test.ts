// @vitest-environment node
import { DEFAULT_MARKERS, parseGenotype } from './genetics';
import { genotypeLine, linePlanPdf } from './linePdf';
import type { LinePlan } from './lines';
import type { Stock } from './records';

const PLAN: LinePlan = {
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
        {
          id: 'a',
          group: 'Virgin females',
          count: '20',
          actual: '18',
          resolution: 'carry',
          source: 'BL 36559',
          reason: 'Mothers',
        },
        {
          id: 'b',
          group: 'Males',
          count: '12',
          actual: '12',
          source: 'BL 55706',
          reason: 'Fathers',
        },
      ],
    },
    {
      id: 'g2',
      title: 'G2 · F1 sib-cross',
      days: 14,
      done: false,
      collections: [
        { id: 'c', group: 'Virgin females', count: '20', source: 'F1 of G1', reason: 'Mothers' },
        { id: 'd', group: 'Males', count: '15', source: 'F1 of G1', reason: 'Fathers' },
      ],
    },
  ],
};
const STOCKS = [
  { name: 'A', number: '36559', genotype: 'Drs-GFP ; Dif[1] cn bw' },
  { name: 'B', number: '55706', genotype: 'y w ; DptA-mCherry' },
] as Stock[];

describe('a line plan as a PDF', () => {
  it('writes genotypes on one line without the wild-type chromosomes at the end', () => {
    expect(genotypeLine(parseGenotype('w ; CyO/Sp'))).toBe('w ; CyO/Sp');
    expect(genotypeLine(parseGenotype('+ ; + ; TM3/TM6B'))).toBe('+ ; + ; TM3/TM6B');
  });

  it('holds the plan, its progress, the cross on hand and what was collected', async () => {
    const bytes = await linePlanPdf(PLAN, STOCKS, DEFAULT_MARKERS, '2026-12-01');
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text.startsWith('%PDF-')).toBe(true);
    for (const words of [
      'Double reporter',
      'step 2 of 2',
      'Step 2 · G2 · F1 sib-cross',
      'Next up',
      'collected 18 \\(guide 20\\)',
      'rest carried',
      'collected ____ \\(guide 20\\)',
      'Drs-GFP ; Dif[1] cn bw',
      'today',
    ])
      expect(text).toContain(words);
  });
});
