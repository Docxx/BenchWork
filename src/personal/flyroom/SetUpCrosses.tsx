import type { ModuleContext } from '@core/api';
import { useState } from 'react';
import { makeCrossLabels } from './crossLabel';
import type { Marker } from './genetics';
import { crossesForStep } from './lineCrosses';
import { stepCross, type Parent } from './lineGuideData';
import type { SavedLine } from './lines';
import type { Stock } from './records';
import { TEMPERATURES } from './schedule';
import { useFly, type FlyStore } from './store';

/**
 * After a step is complete: how many vials of its cross were set up, at what
 * temperature and on which day, then one cross per vial on the Crosses page,
 * with labels for them on request.
 */
export function SetUpCrosses({
  ctx,
  store,
  plan,
  index,
  day,
  stocks,
  markers,
  onClose,
  onMade,
  heading,
}: {
  ctx: ModuleContext;
  store: FlyStore;
  plan: SavedLine;
  index: number;
  day: string;
  stocks: readonly Stock[];
  markers: readonly Marker[];
  onClose: () => void;
  /** Called with the new crosses' paths, such as to note them on a batch. */
  onMade?: (paths: string[]) => void;
  /** The heading, if not that the step is complete. */
  heading?: string;
}) {
  const { crosses } = useFly(store);
  const [vials, setVials] = useState('1');
  const [temperature, setTemperature] = useState<number>(25);
  const [setUp, setSetUp] = useState(day);
  const [made, setMade] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const step = plan.steps[index];
  if (!step) return null;
  const cross = stepCross(plan, index, stocks, markers);
  const names = (who: Parent | null) => who?.label ?? 'not planned';

  async function create() {
    setBusy(true);
    setProblem('');
    try {
      const list = crossesForStep(
        plan,
        index,
        { vials: Number(vials) || 1, temperature, setUp },
        stocks,
        markers,
        crosses,
      );
      const paths = await store.createCrosses(list);
      setMade(paths);
      onMade?.(paths);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'The crosses could not be made.');
    } finally {
      setBusy(false);
    }
  }
  async function labels() {
    setProblem('');
    const mine = crosses.filter((c) => made?.includes(c.path));
    try {
      await makeCrossLabels(ctx, store, mine);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'The labels could not be made.');
    }
  }

  return (
    <section className="fly-editor fly-setup" aria-label="Set up crosses">
      <h4>{heading ?? `Step ${String(index + 1)} · ${step.title} is complete`}</h4>
      {made === null ? (
        <>
          <p>
            Set up crosses: ♀ {names(cross.mothers)} × ♂ {names(cross.fathers)}
          </p>
          <div className="fly-fields">
            <label className="fly-field">
              Vials
              <input
                type="number"
                min={1}
                max={50}
                value={vials}
                onChange={(e) => {
                  setVials(e.target.value);
                }}
              />
            </label>
            <label className="fly-field">
              Temperature
              <select
                value={temperature}
                onChange={(e) => {
                  setTemperature(Number(e.target.value));
                }}
              >
                {TEMPERATURES.map((t) => (
                  <option key={t} value={t}>
                    {t} °C
                  </option>
                ))}
              </select>
            </label>
            <label className="fly-field">
              Set up on
              <input
                type="date"
                value={setUp}
                onChange={(e) => {
                  setSetUp(e.target.value);
                }}
              />
            </label>
          </div>
          <div className="fly-bar">
            <button type="button" disabled={busy} onClick={() => void create()}>
              Create crosses
            </button>
            <button type="button" className="quiet" disabled={busy} onClick={onClose}>
              Skip
            </button>
          </div>
        </>
      ) : (
        <>
          <p role="status">
            {made.length === 1 ? '1 cross' : `${String(made.length)} crosses`} added to the Crosses
            page.
          </p>
          <div className="fly-bar">
            <button type="button" onClick={() => void labels()}>
              Make labels
            </button>
            <button type="button" className="quiet" onClick={onClose}>
              Done
            </button>
          </div>
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
    </section>
  );
}
