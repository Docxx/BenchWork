import { Check, Circle, CircleDot } from 'lucide-react';
import type { Marker } from './genetics';
import { GenotypeView } from './GenotypeView';
import { stepCross, timeline, type Parent, type StepCross } from './lineGuideData';
import type { LinePlan, LineStep, SavedLine } from './lines';
import { percent } from './genetics';
import type { Stock } from './records';
import { StepProgress } from './StepProgress';

/** `8 Dec`, from `2026-12-08`. */
export function shortDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  });
}

function days(n: number): string {
  return n === 0 ? 'Same day' : `${String(n)} ${n === 1 ? 'day' : 'days'}`;
}

function ParentBox({ who, parent }: { who: string; parent: Parent | null }) {
  return (
    <div className="fly-guide-parent">
      <small>
        {who}
        {parent ? ` · ${parent.label}` : ''}
      </small>
      {parent?.genotype ? (
        <GenotypeView genotype={parent.genotype} compact />
      ) : (
        <span>{parent ? parent.label : 'Not planned'}</span>
      )}
    </div>
  );
}

/** Mothers × fathers, and the offspring they give, as far as the genotypes are known. */
export function CrossDiagram({ cross }: { cross: StepCross }) {
  if (!cross.mothers && !cross.fathers) return null;
  return (
    <figure className="fly-guide-cross" aria-label="Cross">
      <div className="fly-guide-parents">
        <ParentBox who="♀ Virgins" parent={cross.mothers} />
        <span className="fly-guide-cross-times" aria-hidden>
          ×
        </span>
        <ParentBox who="♂ Males" parent={cross.fathers} />
      </div>
      {cross.offspring.length > 0 && (
        <>
          <span className="fly-guide-cross-arrow" aria-hidden>
            ↓
          </span>
          <ul className="fly-guide-cross-offspring" aria-label="Offspring">
            {cross.offspring.map((p, i) => (
              <li key={i}>
                <small>
                  {p.sex === 'female' ? '♀' : '♂'} {percent(p.share)}
                  {p.markers.length > 0 ? ` · ${p.markers.join(' ')}` : ''}
                </small>
                <GenotypeView genotype={p.genotype} compact />
              </li>
            ))}
          </ul>
        </>
      )}
    </figure>
  );
}

function Collections({ plan, step }: { plan: LinePlan; step: LineStep }) {
  if (step.collections.length === 0) return <p>No collection planned.</p>;
  return (
    <ul className="fly-collect" aria-label="Collections">
      {step.collections.map((c) => {
        const forOther = c.neededBy && c.neededBy !== step.id;
        const other = plan.steps.find((s) => s.id === c.neededBy);
        const short = step.done && Number(c.actual) < Number(c.count);
        return (
          <li key={c.id}>
            {c.actual && Number(c.actual) >= Number(c.count) ? (
              <Check size={16} aria-label="Collected" />
            ) : (
              <Circle size={16} aria-hidden />
            )}
            <span>
              <strong>
                {c.count} {c.group.toLowerCase()}
              </strong>{' '}
              from {c.source}
              {c.reason ? ` · ${c.reason}` : ''}
              {forOther && other ? (
                <>
                  {' '}
                  · for <a href={'#line-step-' + other.id}>{other.title}</a>
                </>
              ) : null}
            </span>
            {c.actual && (
              <small>
                {c.actual} of {c.count}
                {short &&
                  (c.resolution === 'carry' ? ', rest carried' : c.note ? `, ${c.note}` : '')}
              </small>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * A transgenic line plan as a guide: a timeline across the weeks, the step
 * you are on with its cross and what to collect, and the other steps folded.
 */
export function LineGuide({
  plan,
  stocks,
  markers,
  today,
  busy,
  save,
}: {
  plan: SavedLine;
  stocks: readonly Stock[];
  markers: readonly Marker[];
  today: string;
  busy: boolean;
  save: (plan: LinePlan) => Promise<void>;
}) {
  const line = timeline(plan, today);
  const next = plan.template ? -1 : plan.steps.findIndex((s) => !s.done);
  const done = plan.steps.filter((s) => s.done).length;
  const current = line.steps[next];

  return (
    <div className="fly-guide">
      <p role="status">
        {plan.template
          ? 'Reusable template'
          : next < 0
            ? 'Plan complete'
            : `Step ${String(next + 1)} of ${String(plan.steps.length)}`}{' '}
        · {done} of {plan.steps.length} complete · {shortDate(line.start)} to {shortDate(line.end)}
      </p>

      <div className="fly-timeline" role="list" aria-label="Line timeline">
        {line.steps.map((s) => (
          <a
            key={s.step.id}
            role="listitem"
            href={'#line-step-' + s.step.id}
            className={`fly-timeline-step ${s.state}`}
            style={{ left: `${String(s.left * 100)}%`, width: `${String(s.width * 100)}%` }}
            title={`${s.step.title}: ${shortDate(s.start)} to ${shortDate(s.end)}`}
            aria-current={s.state === 'now' ? 'step' : undefined}
          >
            {s.state === 'done' && <Check size={14} aria-hidden />}
            {s.label}
          </a>
        ))}
        {line.today !== null && !plan.template && (
          <span
            className="fly-timeline-today"
            style={{ left: `${String(line.today * 100)}%` }}
            aria-label="Today"
          >
            <small>today</small>
          </span>
        )}
      </div>
      <div className="fly-timeline-dates" aria-hidden>
        <span>{shortDate(line.start)}</span>
        <span>{shortDate(line.end)}</span>
      </div>

      {current && (
        <section
          id={'line-step-' + current.step.id}
          className="fly-editor fly-now"
          aria-label="Current step"
        >
          <header>
            <h4>
              <CircleDot size={16} aria-hidden /> Step {next + 1} · {current.step.title}
            </h4>
            <span>
              {shortDate(current.start)} to {shortDate(current.end)} · {days(current.step.days)}
            </span>
          </header>
          <CrossDiagram cross={stepCross(plan, next, stocks, markers)} />
          <h5>Collect this step</h5>
          <StepProgress
            key={JSON.stringify([plan.path, current.step])}
            plan={plan}
            step={current.step}
            busy={busy}
            save={save}
          />
        </section>
      )}

      <div className="fly-guide-steps">
        {line.steps.map((s, i) =>
          i === next ? null : (
            <details key={s.step.id} id={'line-step-' + s.step.id} className="fly-folded">
              <summary>
                {s.state === 'done' ? (
                  <Check size={16} aria-hidden />
                ) : (
                  <Circle size={16} aria-hidden />
                )}
                <span>
                  Step {i + 1} · {s.step.title}
                </span>
                <small>
                  {plan.template
                    ? days(s.step.days)
                    : s.state === 'done'
                      ? `Complete ${shortDate(s.step.completedOn || s.end)}`
                      : `from ${shortDate(s.start)}`}
                </small>
              </summary>
              <CrossDiagram cross={stepCross(plan, i, stocks, markers)} />
              <Collections plan={plan} step={s.step} />
            </details>
          ),
        )}
      </div>
    </div>
  );
}
