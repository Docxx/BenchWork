import { formatGenotype } from './genetics';
import { stepCross, stepLabel, timeline } from './lineGuideData';
import type { LinePlan } from './lines';
import type { Stock } from './records';

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Missing in the test');
  return value;
}

const stock = (name: string, number: string, genotype: string) =>
  ({ path: `Fly room/Stocks/${name}.flystock.yaml`, name, number, genotype }) as Stock;

const STOCKS = [
  stock('Drs-GFP Dif', '36559', 'Drs-GFP ; Dif[1] cn bw'),
  stock('DptA', '55706', 'y w ; DptA-mCherry'),
];

const PLAN: LinePlan = {
  name: 'Drs-GFP ; DptA-mCherry double reporter',
  start: '2026-11-24',
  steps: [
    {
      id: 'g1',
      title: 'G1 · BL 36559 virgins × BL 55706 males',
      days: 14,
      done: true,
      completedOn: '2026-12-01',
      collections: [
        { id: 'a', group: 'Virgin females', count: '20', source: 'BL 36559', reason: 'Mothers' },
        { id: 'b', group: 'Males', count: '12', source: 'BL 55706', reason: 'Fathers' },
      ],
    },
    {
      id: 'g2',
      title: 'G2 · F1 sib-cross, and first usable double reporters',
      days: 14,
      done: false,
      collections: [
        { id: 'c', group: 'Virgin females', count: '20', source: 'F1 of G1', reason: 'Mothers' },
        { id: 'd', group: 'Males', count: '15', source: 'F1 of G1', reason: 'Fathers' },
        {
          id: 'e',
          group: 'Virgin females',
          count: '2',
          source: 'BL 36559',
          reason: 'Carried',
          neededBy: 'g1',
        },
      ],
    },
    { id: 'g3', title: 'G3 · Single pairs', days: 10, done: false, collections: [] },
  ],
};

describe('the transgenic line guide', () => {
  it('names steps by their generation', () => {
    expect(stepLabel(must(PLAN.steps[1]))).toBe('G2');
  });

  it('works out a cross from stocks, and the next from its F1', () => {
    const g1 = stepCross(PLAN, 0, STOCKS);
    expect(g1.mothers?.label).toBe('BL 36559');
    expect(formatGenotype(must(must(g1.mothers).genotype))).toBe('Drs-GFP ; Dif[1] cn bw ; + ; +');
    const daughters = g1.offspring.find((p) => p.sex === 'female');
    expect(formatGenotype(must(daughters).genotype)).toBe(
      'Drs-GFP/y w ; Dif[1] cn bw/DptA-mCherry ; + ; +',
    );

    const g2 = stepCross(PLAN, 1, STOCKS);
    expect(g2.mothers?.label).toBe('F1 of G1');
    expect(g2.mothers?.genotype).toEqual(daughters?.genotype);
    expect(g2.fathers?.genotype?.[0]).toEqual(['Drs-GFP', 'Y']);
    expect(g2.offspring.length).toBeGreaterThan(0);
  });

  it('reads a genotype written in brackets when there is no stock, and shows names alone otherwise', () => {
    const plan: LinePlan = {
      ...PLAN,
      steps: [
        {
          ...must(PLAN.steps[0]),
          collections: [
            {
              id: 'a',
              group: 'Virgin females',
              count: '5',
              source: 'Lab line (w ; Sco/CyO)',
              reason: '',
            },
            { id: 'b', group: 'Males', count: '5', source: 'Unknown line', reason: '' },
          ],
        },
      ],
    };
    const c = stepCross(plan, 0, []);
    expect(c.mothers).toMatchObject({ label: 'Lab line' });
    expect(formatGenotype(must(must(c.mothers).genotype))).toBe('w ; Sco/CyO ; + ; +');
    expect(c.fathers).toEqual({ label: 'Unknown line', genotype: null });
    expect(c.offspring).toEqual([]);
  });

  it('lays steps along their dates, with today marked', () => {
    const t = timeline(PLAN, '2026-12-01');
    expect(t.steps.map((s) => [s.label, s.state])).toEqual([
      ['G1', 'done'],
      ['G2', 'now'],
      ['G3', 'later'],
    ]);
    expect(t.start).toBe('2026-11-24');
    expect(t.end).toBe('2026-12-25');
    expect(must(t.steps[0]).left).toBe(0);
    expect(t.today).toBeCloseTo(7 / 31);
    expect(timeline(PLAN, '2027-03-01').today).toBeNull();
  });
});
