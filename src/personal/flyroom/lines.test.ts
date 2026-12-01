import {
  changeStep,
  collected,
  completeStep,
  scheduleLine,
  withBatches,
  type Collection,
  type LinePlan,
} from './lines';

const collection = (over: Partial<Collection> = {}): Collection => ({
  id: 'c',
  group: 'Virgin females',
  count: '20',
  source: 'BL 36559',
  reason: '',
  ...over,
});

const PLAN: LinePlan = {
  name: 'Reporter',
  start: '2026-11-01',
  steps: [
    { id: 'a', title: 'G1', days: 14, done: false, collections: [collection()] },
    { id: 'b', title: 'G2', days: 10, done: false, collections: [] },
  ],
};

describe('a line plan over time', () => {
  it('runs each step from the end of the one before, as planned', () => {
    expect(scheduleLine(PLAN).map(({ start, end }) => [start, end])).toEqual([
      ['2026-11-01', '2026-11-15'],
      ['2026-11-15', '2026-11-25'],
    ]);
  });

  it('moves the later steps to follow when a step really started or finished', () => {
    const early = changeStep(PLAN, 'a', (s) => ({ ...s, done: true, completedOn: '2026-11-10' }));
    expect(scheduleLine(early)[1]).toMatchObject({ start: '2026-11-10', end: '2026-11-20' });
    const late = changeStep(early, 'a', (s) => ({ ...s, completedOn: '2026-11-20' }));
    expect(scheduleLine(late)[1]).toMatchObject({ start: '2026-11-20', end: '2026-11-30' });
    const started = changeStep(PLAN, 'a', (s) => ({ ...s, startedOn: '2026-10-28' }));
    expect(scheduleLine(started).map(({ start }) => start)).toEqual(['2026-10-28', '2026-11-11']);
  });
});

describe('collecting in batches', () => {
  it('totals the batches, in date order, and keeps the total as the count', () => {
    const c = withBatches(collection(), [
      { id: '2', date: '2026-11-03', count: 10, crosses: [] },
      { id: '1', date: '2026-11-02', count: 10, crosses: [] },
      { id: '3', date: '2026-11-04', count: 8, crosses: [] },
    ]);
    expect(c.batches?.map((b) => b.id)).toEqual(['1', '2', '3']);
    expect(collected(c)).toBe(28);
    expect(c.actual).toBe('28');
    expect(collected(collection({ actual: '18' }))).toBe(12 + 6);
  });

  it('completes a step with whatever was collected, carrying the rest only if asked', () => {
    const short = withBatches(collection(), [
      { id: '1', date: '2026-11-02', count: 12, crosses: [] },
    ]);
    const step = { ...PLAN.steps[0], collections: [short] } as LinePlan['steps'][number];
    const done = completeStep(PLAN, step, '2026-11-12');
    expect(done.steps[0]).toMatchObject({ done: true, completedOn: '2026-11-12' });
    expect(done.steps[1]?.collections).toEqual([]);
    expect(() =>
      completeStep(PLAN, { ...step, collections: [collection()] }, '2026-11-12'),
    ).not.toThrow();

    const carried = completeStep(
      PLAN,
      { ...step, collections: [{ ...short, resolution: 'carry' }] },
      '2026-11-12',
    );
    expect(carried.steps[1]?.collections[0]).toMatchObject({
      count: '8',
      carried: true,
      batches: [],
    });
  });
});
