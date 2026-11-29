/**
 * Spaced repetition for study sets: after each card the person says how
 * well they knew it, and the next review is set by a simple SM-2 style
 * schedule. Each set's reviews live beside it, `Name.quiz.yaml` with
 * `Name.reviews.json`, so they sync with the vault and the set's own file
 * is never changed by reviewing.
 */
import type { Bank, Question } from './model';
import { readyQuestions } from './model';

export type Grade = 'again' | 'hard' | 'good' | 'easy';
export const GRADES: readonly { grade: Grade; label: string }[] = [
  { grade: 'again', label: 'Again' },
  { grade: 'hard', label: 'Hard' },
  { grade: 'good', label: 'Good' },
  { grade: 'easy', label: 'Easy' },
];

/** Where a card stands. */
export interface CardState {
  /** How quickly its gaps grow; 1.3 at least, 2.5 to start. */
  ease: number;
  /** Days until the next review, as last set. */
  interval: number;
  /** Reviews in a row not marked again. */
  reps: number;
  /** Times it was forgotten after being learnt. */
  lapses: number;
  /** `YYYY-MM-DD` it is next due. */
  due: string;
  /** `YYYY-MM-DD` it was last reviewed. */
  last: string;
  /** `YYYY-MM-DD` it was first reviewed, to count new cards a day. */
  first: string;
}

export interface Reviews {
  version: 1;
  /** By the card's id. Cards never reviewed have none. */
  cards: Record<string, CardState>;
}

export const emptyReviews = (): Reviews => ({ version: 1, cards: {} });

/** At most this many cards never seen are brought in each day. */
export const NEW_PER_DAY = 20;

/** The reviews file beside a set: `A.quiz.yaml` gives `A.reviews.json`. */
export function reviewsPath(setPath: string): string {
  return setPath.replace(/\.quiz\.yaml$/i, '') + '.reviews.json';
}

export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function dayOf(date: Date): string {
  return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Reads a reviews file, keeping only well-formed cards. Never throws. */
export function parseReviews(text: string | null): Reviews {
  if (text === null || text.trim() === '') return emptyReviews();
  try {
    const raw = JSON.parse(text) as { cards?: unknown };
    const cards: Record<string, CardState> = {};
    if (raw.cards && typeof raw.cards === 'object') {
      for (const [id, value] of Object.entries(raw.cards as Record<string, unknown>)) {
        if (!value || typeof value !== 'object') continue;
        const c = value as Record<string, unknown>;
        const num = (k: string, min: number) =>
          typeof c[k] === 'number' && Number.isFinite(c[k]) ? Math.max(min, c[k]) : min;
        if (typeof c['due'] !== 'string' || !DAY.test(c['due'])) continue;
        cards[id] = {
          ease: num('ease', 1.3),
          interval: num('interval', 0),
          reps: Math.floor(num('reps', 0)),
          lapses: Math.floor(num('lapses', 0)),
          due: c['due'],
          last: typeof c['last'] === 'string' && DAY.test(c['last']) ? c['last'] : c['due'],
          first:
            typeof c['first'] === 'string' && DAY.test(c['first'])
              ? c['first']
              : typeof c['last'] === 'string' && DAY.test(c['last'])
                ? c['last']
                : c['due'],
        };
      }
    }
    return { version: 1, cards };
  } catch {
    return emptyReviews();
  }
}

export function writeReviews(reviews: Reviews): string {
  return `${JSON.stringify(reviews, null, 2)}\n`;
}

/** A card's state after a review on `today`. */
export function schedule(state: CardState | undefined, grade: Grade, today: string): CardState {
  const s = state ?? {
    ease: 2.5,
    interval: 0,
    reps: 0,
    lapses: 0,
    due: today,
    last: today,
    first: today,
  };
  let { ease, interval, reps, lapses } = s;
  if (grade === 'again') {
    if (reps > 0) lapses += 1;
    reps = 0;
    interval = 1;
    ease = Math.max(1.3, ease - 0.2);
  } else if (grade === 'hard') {
    interval = reps === 0 ? 1 : Math.max(interval + 1, Math.round(interval * 1.2));
    ease = Math.max(1.3, ease - 0.15);
    reps += 1;
  } else if (grade === 'good') {
    interval =
      reps === 0 ? 1 : reps === 1 ? 3 : Math.max(interval + 1, Math.round(interval * ease));
    reps += 1;
  } else {
    interval =
      reps === 0 ? 3 : reps === 1 ? 5 : Math.max(interval + 2, Math.round(interval * ease * 1.3));
    ease += 0.15;
    reps += 1;
  }
  ease = Math.round(ease * 100) / 100;
  return {
    ease,
    interval,
    reps,
    lapses,
    due: addDays(today, interval),
    last: today,
    first: s.first,
  };
}

/**
 * The cards to review today: those due (most overdue first), then cards
 * never seen, up to the day's limit of new ones, less those already begun today.
 */
export function dueCards(bank: Bank, reviews: Reviews, today: string): Question[] {
  const ready = readyQuestions(bank);
  const due = ready
    .filter((q) => {
      const c = reviews.cards[q.id];
      return c !== undefined && c.due <= today;
    })
    .sort((a, b) => (reviews.cards[a.id]?.due ?? '').localeCompare(reviews.cards[b.id]?.due ?? ''));
  const startedToday = Object.values(reviews.cards).filter((c) => c.first === today).length;
  const fresh = ready
    .filter((q) => reviews.cards[q.id] === undefined)
    .slice(0, Math.max(0, NEW_PER_DAY - startedToday));
  return [...due, ...fresh];
}
