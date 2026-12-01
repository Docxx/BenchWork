import type { ModuleContext } from '@core/api';
import { X } from 'lucide-react';
import { useState } from 'react';
import type { Marker } from './genetics';
import { stepCross } from './lineGuideData';
import {
  changeStep,
  collected,
  completeStep,
  withBatches,
  type Batch,
  type Collection,
  type LinePlan,
  type SavedLine,
} from './lines';
import type { Stock } from './records';
import { SetUpCrosses } from './SetUpCrosses';
import { today, useFly, type FlyStore } from './store';

/** `1 Dec`, from `2026-12-01`. */
function shortDay(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso)
    ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
    : iso;
}

/**
 * What was collected for a step, batch by batch, each on its own day and
 * with crosses set up from it; when the step started and finished; and, for
 * the step on hand, marking it complete. The planned numbers are a guide:
 * whatever was collected is accepted, and every date can be set after the
 * fact, so the plan's later steps move to follow.
 */
export function StepProgress({
  ctx,
  store,
  plan,
  index,
  busy,
  save,
  stocks,
  markers,
  onComplete,
}: {
  ctx: ModuleContext;
  store: FlyStore;
  plan: SavedLine;
  index: number;
  busy: boolean;
  save: (p: LinePlan) => Promise<void>;
  stocks: readonly Stock[];
  markers: readonly Marker[];
  /** Called once the step is saved as complete, with the day it was done. */
  onComplete?: (day: string) => void;
}) {
  const { crosses } = useFly(store);
  const [adding, setAdding] = useState<Record<string, { date: string; count: string }>>({});
  const [setting, setSetting] = useState<{ collection: string; batch: string } | null>(null);
  const [doneOn, setDoneOn] = useState(today());
  const [carry, setCarry] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const step = plan.steps[index];
  if (!step) return null;
  const current = !step.done;
  const parents = stepCross(plan, index, stocks, markers);
  const hasCross = !!(parents.mothers || parents.fathers);

  const saveCollection = (id: string, change: (c: Collection) => Collection) =>
    save(
      changeStep(plan, step.id, (s) => ({
        ...s,
        collections: s.collections.map((c) => (c.id === id ? change(c) : c)),
      })),
    );
  const saveBatch = (c: Collection, id: string, change: Partial<Batch>) =>
    saveCollection(c.id, (col) =>
      withBatches(
        col,
        (col.batches ?? []).map((b) => (b.id === id ? { ...b, ...change } : b)),
      ),
    );
  const nameOf = (path: string) =>
    crosses.find((x) => x.path === path)?.name.replace(/^.* (vial \d+)$/, '$1') ?? 'a cross';

  function complete() {
    if (!step) return;
    setError('');
    try {
      const ready = {
        ...step,
        collections: step.collections.map((c) => ({
          ...c,
          resolution: (carry[c.id] ?? c.resolution === 'carry') ? 'carry' : '',
          note: notes[c.id] ?? c.note ?? '',
        })),
      };
      const day = doneOn || today();
      void save(completeStep(plan, ready, day)).then(() => {
        onComplete?.(day);
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The step could not be completed.');
    }
  }

  return (
    <div className="fly-progress">
      <div className="fly-fields fly-step-dates">
        <label className="fly-field">
          Started on
          <input
            type="date"
            value={step.startedOn ?? ''}
            disabled={busy}
            onChange={(e) => {
              void save(changeStep(plan, step.id, (s) => ({ ...s, startedOn: e.target.value })));
            }}
          />
        </label>
        {step.done && (
          <label className="fly-field">
            Done on
            <input
              type="date"
              value={step.completedOn ?? ''}
              disabled={busy}
              onChange={(e) => {
                if (e.target.value)
                  void save(
                    changeStep(plan, step.id, (s) => ({ ...s, completedOn: e.target.value })),
                  );
              }}
            />
          </label>
        )}
      </div>

      {step.collections.map((c) => {
        const total = collected(c);
        const guide = Number(c.count) || 0;
        const draft = adding[c.id] ?? { date: today(), count: '' };
        const missing = guide - total;
        return (
          <fieldset className="fly-line-collection" key={c.id} disabled={busy}>
            <legend>
              <strong>
                {c.count} {c.group.toLowerCase()}
              </strong>{' '}
              from {c.source}
              {c.reason ? <small> · {c.reason}</small> : null}
            </legend>
            <p className="fly-collected">
              Collected {total}
              {guide > 0 ? ` · guide ${String(guide)}` : ''}
            </p>
            {(c.batches ?? []).length > 0 && (
              <ul className="fly-batches" aria-label="Batches">
                {(c.batches ?? []).map((b) => (
                  <li key={b.id}>
                    <input
                      type="date"
                      aria-label="Collected on"
                      value={b.date}
                      onChange={(e) => {
                        if (e.target.value) void saveBatch(c, b.id, { date: e.target.value });
                      }}
                    />
                    <input
                      type="number"
                      min="0"
                      aria-label="Number collected"
                      defaultValue={b.count}
                      onBlur={(e) => {
                        const n = Math.max(0, Math.floor(Number(e.target.value) || 0));
                        if (n !== b.count) void saveBatch(c, b.id, { count: n });
                      }}
                    />
                    <span className="fly-batch-crosses">
                      {b.crosses.length > 0 ? `Crosses: ${b.crosses.map(nameOf).join(', ')}` : ''}
                    </span>
                    {hasCross && !plan.template && (
                      <button
                        type="button"
                        className="quiet"
                        onClick={() => {
                          setSetting({ collection: c.id, batch: b.id });
                        }}
                      >
                        Set up crosses
                      </button>
                    )}
                    <button
                      type="button"
                      className="quiet"
                      aria-label={`Remove the ${shortDay(b.date)} batch`}
                      onClick={() => {
                        void saveCollection(c.id, (col) =>
                          withBatches(
                            col,
                            (col.batches ?? []).filter((x) => x.id !== b.id),
                          ),
                        );
                      }}
                    >
                      <X size={14} aria-hidden />
                    </button>
                    {setting?.collection === c.id && setting.batch === b.id && (
                      <SetUpCrosses
                        ctx={ctx}
                        store={store}
                        plan={plan}
                        index={index}
                        day={b.date}
                        stocks={stocks}
                        markers={markers}
                        heading={`Set up crosses from the ${shortDay(b.date)} batch`}
                        onMade={(paths) => {
                          void saveBatch(c, b.id, { crosses: [...b.crosses, ...paths] });
                        }}
                        onClose={() => {
                          setSetting(null);
                        }}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
            {(c.batches ?? []).length === 0 && c.actual && (
              <p className="hint">Counted before batches: {c.actual}.</p>
            )}
            <div className="fly-fields fly-add-batch">
              <label className="fly-field">
                Collected on
                <input
                  type="date"
                  value={draft.date}
                  onChange={(e) => {
                    setAdding({ ...adding, [c.id]: { ...draft, date: e.target.value } });
                  }}
                />
              </label>
              <label className="fly-field">
                Number
                <input
                  type="number"
                  min="0"
                  value={draft.count}
                  onChange={(e) => {
                    setAdding({ ...adding, [c.id]: { ...draft, count: e.target.value } });
                  }}
                />
              </label>
              <button
                type="button"
                disabled={!draft.date || !(Number(draft.count) > 0)}
                onClick={() => {
                  const batch: Batch = {
                    id: crypto.randomUUID(),
                    date: draft.date,
                    count: Math.floor(Number(draft.count)),
                    crosses: [],
                  };
                  void saveCollection(c.id, (col) =>
                    withBatches(col, [...(col.batches ?? []), batch]),
                  );
                  setAdding({ ...adding, [c.id]: { date: draft.date, count: '' } });
                }}
              >
                Add batch
              </button>
            </div>
            {current && missing > 0 && total > 0 && (
              <div className="fly-fields">
                <label className="choice">
                  <input
                    type="checkbox"
                    checked={carry[c.id] ?? c.resolution === 'carry'}
                    onChange={(e) => {
                      setCarry({ ...carry, [c.id]: e.target.checked });
                    }}
                  />
                  Carry the remaining {missing} to the next step
                </label>
                <label className="fly-field">
                  Note
                  <input
                    value={notes[c.id] ?? c.note ?? ''}
                    onChange={(e) => {
                      setNotes({ ...notes, [c.id]: e.target.value });
                    }}
                  />
                </label>
              </div>
            )}
          </fieldset>
        );
      })}

      {current && !plan.template && (
        <div className="fly-bar">
          <label className="fly-field">
            Done on
            <input
              type="date"
              value={doneOn}
              onChange={(e) => {
                setDoneOn(e.target.value);
              }}
            />
          </label>
          <button type="button" disabled={busy} onClick={complete}>
            Mark step complete
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
