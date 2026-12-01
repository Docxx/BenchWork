import type { Step } from './schedule';
import { addDays } from './schedule';

const ms = (iso: string) => new Date(`${iso}T00:00:00Z`).getTime();

/** `4 Dec`, from `2026-12-04`. */
function shortDay(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  });
}

/**
 * A cross's dates at a glance: a bar from setting up to the last day to
 * collect, with the flip and first hatch marked, the collecting window
 * shaded, and today, so what to do this week can be seen.
 */
export function CrossDates({
  setUp,
  timetable,
  done,
  today,
}: {
  setUp: string;
  timetable: readonly Step[];
  done: readonly string[];
  today: string;
}) {
  const collect = timetable.find((s) => s.id === 'collect');
  const last = timetable.find((s) => s.id === 'last');
  if (!last || !/^\d{4}-\d{2}-\d{2}$/.test(setUp)) return null;
  const end = addDays(last.date, 1);
  const span = Math.max(1, ms(end) - ms(setUp));
  const at = (iso: string) => Math.min(100, Math.max(0, ((ms(iso) - ms(setUp)) / span) * 100));
  const now = ms(today) >= ms(setUp) && ms(today) <= ms(end) ? at(today) : null;
  const marks = timetable.filter((s) => s.id === 'flip' || s.id === 'hatch');

  return (
    <figure className="fly-cross-dates" aria-label="Cross dates">
      <div className="fly-cross-dates-bar">
        {collect && (
          <span
            className={`fly-cross-dates-window${done.includes('collect') ? ' done' : ''}`}
            style={{
              left: `${String(at(collect.date))}%`,
              width: `${String(at(collect.until ?? last.date) - at(collect.date))}%`,
            }}
            title={`${collect.title}: ${shortDay(collect.date)} to ${shortDay(collect.until ?? last.date)}`}
          >
            Collect
          </span>
        )}
        {marks.map((s) => (
          <span
            key={s.id}
            className={`fly-cross-dates-mark${done.includes(s.id) ? ' done' : ''}`}
            style={{ left: `${String(at(s.date))}%` }}
            title={`${s.title}: ${shortDay(s.date)}`}
          >
            <small>{s.id === 'flip' ? 'Flip' : 'Hatch'}</small>
          </span>
        ))}
        {now !== null && (
          <span className="fly-cross-dates-today" style={{ left: `${String(now)}%` }}>
            <small>today</small>
          </span>
        )}
      </div>
      <figcaption className="fly-cross-dates-scale">
        <span>Set up {shortDay(setUp)}</span>
        {marks.map((s) => (
          <span key={s.id}>
            {s.id === 'flip' ? 'Flip' : 'Hatch'} {shortDay(s.date)}
          </span>
        ))}
        <span>Last day {shortDay(last.date)}</span>
      </figcaption>
    </figure>
  );
}
