// @vitest-environment node
import { newBank, newQuestion, type Bank } from './model';
import {
  dueCards,
  NEW_PER_DAY,
  parseReviews,
  reviewsPath,
  schedule,
  writeReviews,
  type Reviews,
} from './reviews';

const card = (id: string) => ({ ...newQuestion(), id, prompt: `Q ${id}`, answer: 'A' });

describe('the review schedule', () => {
  it('starts with a day, then three, then grows with ease', () => {
    const first = schedule(undefined, 'good', '2026-11-29');
    expect(first).toMatchObject({ interval: 1, reps: 1, due: '2026-11-30', first: '2026-11-29' });
    const second = schedule(first, 'good', '2026-11-30');
    expect(second).toMatchObject({ interval: 3, reps: 2, due: '2026-12-03' });
    const third = schedule(second, 'good', '2026-12-03');
    expect(third.interval).toBe(8);
    expect(third.first).toBe('2026-11-29');
  });

  it('brings a forgotten card back tomorrow, and hard and easy change the gap', () => {
    const known = schedule(schedule(undefined, 'good', '2026-11-01'), 'good', '2026-11-02');
    const forgot = schedule(known, 'again', '2026-11-05');
    expect(forgot).toMatchObject({ interval: 1, reps: 0, lapses: 1, ease: 2.3 });
    expect(schedule(known, 'hard', '2026-11-05').interval).toBeLessThan(
      schedule(known, 'good', '2026-11-05').interval,
    );
    expect(schedule(known, 'easy', '2026-11-05').interval).toBeGreaterThan(
      schedule(known, 'good', '2026-11-05').interval,
    );
    // Ease never drops below 1.3.
    let s = known;
    for (let i = 0; i < 10; i += 1) s = schedule(s, 'again', '2026-11-05');
    expect(s.ease).toBe(1.3);
  });
});

describe('cards due', () => {
  const bank: Bank = {
    ...newBank(),
    questions: [card('a'), card('b'), card('c'), { ...newQuestion(), id: 'blank' }],
  };

  it('gives cards due, most overdue first, then new ones', () => {
    const reviews: Reviews = {
      version: 1,
      cards: {
        a: { ...schedule(undefined, 'good', '2026-11-20'), due: '2026-11-28' },
        b: { ...schedule(undefined, 'good', '2026-11-20'), due: '2026-11-21' },
      },
    };
    expect(dueCards(bank, reviews, '2026-11-29').map((q) => q.id)).toEqual(['b', 'a', 'c']);
    expect(dueCards(bank, reviews, '2026-11-25').map((q) => q.id)).toEqual(['b', 'c']);
  });

  it('brings in at most twenty new cards a day', () => {
    const many: Bank = {
      ...newBank(),
      questions: Array.from({ length: 30 }, (_, i) => card(`n${String(i)}`)),
    };
    expect(dueCards(many, { version: 1, cards: {} }, '2026-11-29')).toHaveLength(NEW_PER_DAY);
    const begun: Reviews = {
      version: 1,
      cards: { n0: schedule(undefined, 'good', '2026-11-29') },
    };
    expect(dueCards(many, begun, '2026-11-29')).toHaveLength(NEW_PER_DAY - 1);
  });
});

describe('the reviews file', () => {
  it('sits beside the set and reads back, skipping what is broken', () => {
    expect(reviewsPath('Teaching/Quizzes/Toll.quiz.yaml')).toBe(
      'Teaching/Quizzes/Toll.reviews.json',
    );
    const reviews: Reviews = {
      version: 1,
      cards: { a: schedule(undefined, 'easy', '2026-11-29') },
    };
    expect(parseReviews(writeReviews(reviews))).toEqual(reviews);
    expect(parseReviews('{"cards":{"x":{"due":"soon"},"y":"no"}}')).toEqual({
      version: 1,
      cards: {},
    });
    expect(parseReviews('not json')).toEqual({ version: 1, cards: {} });
    expect(parseReviews(null)).toEqual({ version: 1, cards: {} });
  });
});
