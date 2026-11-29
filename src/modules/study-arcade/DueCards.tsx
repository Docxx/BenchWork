import { useEffect, useState } from 'react';
import type { ModuleContext } from '@core/api';
import { parseBank } from './model';
import { dayOf, dueCards } from './reviews';
import { readReviews, type StudySession } from './session';

export const SETS = 'Teaching/Quizzes';
export const VIEW = 'study-arcade.view';

/** Every study set with cards due today, and how many. */
export async function dueBySet(
  ctx: ModuleContext,
  today: string,
): Promise<{ path: string; title: string; due: number }[]> {
  if (!(await ctx.vault.exists(SETS))) return [];
  const files = (await ctx.vault.listDir(SETS)).filter((e) => e.name.endsWith('.quiz.yaml'));
  const sets = await Promise.all(
    files.map(async (f) => {
      try {
        const record = await ctx.vault.readRecord(f.path);
        if (record.error) return null;
        const bank = parseBank(record.data);
        const due = dueCards(bank, await readReviews(ctx, f.path), today).length;
        return { path: f.path, title: bank.title, due };
      } catch {
        return null;
      }
    }),
  );
  return sets.filter((s): s is NonNullable<typeof s> => s !== null && s.due > 0);
}

/** "Cards due today": each set with cards due, opening its review. */
export function DueCards({ ctx, session }: { ctx: ModuleContext; session: StudySession }) {
  const [sets, setSets] = useState<{ path: string; title: string; due: number }[] | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => {
      void dueBySet(ctx, dayOf(new Date())).then((found) => {
        if (live) setSets(found);
      });
    };
    load();
    const stop = ctx.vault.watch((change) => {
      if (change.paths.some((p) => p.startsWith(`${SETS}/`))) load();
    });
    return () => {
      live = false;
      stop.dispose();
    };
  }, [ctx]);
  if (sets === null) return <p className="hint">Looking for cards…</p>;
  if (sets.length === 0) return <p className="hint">No cards are due today.</p>;
  return (
    <ul className="study-due">
      {sets.map((s) => (
        <li key={s.path}>
          <span>
            {s.title}: {s.due} due
          </span>
          <button
            type="button"
            className="quiet"
            onClick={() => {
              session.reviewWhenShown(s.path);
              void ctx.app.openView(VIEW);
            }}
          >
            Review
          </button>
        </li>
      ))}
    </ul>
  );
}
