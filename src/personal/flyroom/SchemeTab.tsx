import { useMemo, useState } from 'react';
import { formatGenotype } from './genetics';
import { GenotypeView } from './GenotypeView';
import { planFromScheme } from './schemePlan';
import {
  combine,
  describeScheme,
  designScheme,
  isScheme,
  written,
  type Combination,
  type Scheme,
  type SchemeStep,
} from './scheme';
import { TEMPERATURES, type Temperature } from './schedule';
import { useFly, today, type FlyStore } from './store';

/** The two ways in: put two lines together, or aim at a genotype. */
type Mode = 'lines' | 'target';

function Key({ step }: { step: SchemeStep }) {
  const s = step.selection;
  const who = s.bothSexes
    ? s.virgins
      ? 'virgins and their brothers'
      : 'both sexes'
    : s.sex === 'female'
      ? s.virgins
        ? 'virgin females'
        : 'females'
      : 'males';
  return (
    <p className="fly-scheme-key">
      <strong>Score</strong> {s.keep.length > 0 ? s.keep.join(', ') : 'no marker to keep'}
      {s.discard.length > 0 && <>, not {s.discard.join(', ')}</>}; keep {who}.
      {s.bySight ? (
        <span className="fly-tag">By sight</span>
      ) : (
        <span className="fly-tag warn">{s.confirm?.kind ?? 'Not by sight'}</span>
      )}
    </p>
  );
}

function Steps({ scheme }: { scheme: Scheme }) {
  return (
    <ol className="fly-scheme-steps" aria-label="Generations">
      {scheme.steps.map((step) => (
        <li key={step.label}>
          <h4>
            {step.label}. {step.mothers.label} virgins × {step.fathers.label} males
          </h4>
          <div className="fly-scheme-cross">
            <GenotypeView genotype={step.mothers.genotype} compact />
            <span aria-hidden="true">×</span>
            <GenotypeView genotype={step.fathers.genotype} compact />
          </div>
          <p className="fly-scheme-keep">
            Keep <GenotypeView genotype={step.keep.genotype} compact />
          </p>
          <Key step={step} />
          {step.selection.confirm !== null && (
            <p className="notice">{step.selection.confirm.why}</p>
          )}
          {step.notes.map((note) => (
            <p key={note} className="hint">
              {note}
            </p>
          ))}
        </li>
      ))}
      {scheme.recombination.map((screen) => (
        <li key={screen.chromosome} className="fly-scheme-screen">
          <h4>
            Recombination screen on{' '}
            {screen.chromosome === 'X' ? 'the X' : `chromosome ${screen.chromosome}`}
          </h4>
          <p className="notice">{screen.note}</p>
          <p className="hint">
            Adds about {screen.generations} generations, and {screen.lines} lines to screen.
          </p>
        </li>
      ))}
    </ol>
  );
}

function Summary({ scheme }: { scheme: Scheme }) {
  return (
    <p className="fly-scheme-summary">
      <strong>{scheme.generations} generations</strong>, about {Math.round(scheme.days / 7)} weeks.{' '}
      {scheme.confirmations === 0
        ? 'Every step can be scored by sight.'
        : `${String(scheme.confirmations)} step${scheme.confirmations > 1 ? 's' : ''} cannot be scored by sight.`}
      {scheme.recombination.length > 0 && ' A recombination screen is unavoidable.'}
    </p>
  );
}

function Comparison({ found }: { found: Combination }) {
  return (
    <div
      className={found.route === 'assortment' ? 'fly-scheme-verdict' : 'fly-scheme-verdict warn'}
    >
      <h3>{found.route === 'assortment' ? 'Free assortment' : 'Recombination needed'}</h3>
      <p>{found.why}</p>
      {found.reverse !== null && (
        <p className="notice">
          <strong>Cross this way round.</strong> {found.reverse.why}
        </p>
      )}
      {found.notes.map((note) => (
        <p key={note} className="notice">
          {note}
        </p>
      ))}
      <table aria-label="Where each chromosome comes from">
        <thead>
          <tr>
            <th scope="col">Chromosome</th>
            <th scope="col">{found.a.name}</th>
            <th scope="col">{found.b.name}</th>
          </tr>
        </thead>
        <tbody>
          {found.chromosomes
            .filter((c) => c.fromA.length > 0 || c.fromB.length > 0)
            .map((c) => (
              <tr key={c.chromosome} className={c.clash ? 'clash' : ''}>
                <th scope="row">{c.chromosome}</th>
                <td>{c.fromA.join(', ') || '—'}</td>
                <td>{c.fromB.join(', ') || '—'}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Design a scheme: pick two lines and see whether they assort or have to be
 * recombined, or type a target genotype. Either way the route comes back
 * generation by generation, with the markers to score at each step, the
 * steps that no marker can settle, and the cost of the alternatives. Save as
 * a line plan puts it in Transgenic lines.
 */
export function SchemeTab({ store }: { store: FlyStore }) {
  const { stocks, settings } = useFly(store);
  const [mode, setMode] = useState<Mode>('lines');
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [target, setTarget] = useState('');
  const [temperature, setTemperature] = useState<Temperature>(25);
  const [rate, setRate] = useState('10');
  const [route, setRoute] = useState(0);
  const [note, setNote] = useState<string | null>(null);

  const options = useMemo(
    () => ({
      markers: settings.markers,
      timings: settings.timings,
      temperature,
      recombinationRate: Math.min(Math.max(Number(rate) || 10, 0.05), 50) / 100,
    }),
    [settings.markers, settings.timings, temperature, rate],
  );

  const a = stocks.find((s) => s.name === first);
  const b = stocks.find((s) => s.name === second);
  const found = useMemo(
    () => (mode === 'lines' && a && b ? combine(a, b, stocks, options) : null),
    [mode, a, b, stocks, options],
  );
  const aimed = useMemo(
    () =>
      mode === 'target' && target.trim() !== '' ? designScheme(target, stocks, options) : null,
    [mode, target, stocks, options],
  );
  const result = found?.scheme ?? aimed;
  const best = result !== null && isScheme(result) ? result : null;
  const routes = best ? [best, ...best.alternatives] : [];
  const shown = routes[Math.min(route, routes.length - 1)] ?? null;

  const save = async () => {
    if (!shown) return;
    const name =
      mode === 'lines' && a && b
        ? `${a.name} ; ${b.name}`
        : written(shown.target).replace(/[\\/:*?"<>|]/g, '-');
    await store.saveLine(planFromScheme(shown, name, today()), undefined);
    setNote(`Saved as a line plan: ${name}. It is on the Transgenic lines tab.`);
  };

  return (
    <section aria-label="Design a scheme" className="fly-scheme">
      <div className="ribbon-tabs" role="tablist" aria-label="Design from">
        {(
          [
            ['lines', 'Two lines'],
            ['target', 'A target genotype'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={mode === id}
            onClick={() => {
              setMode(id);
              setRoute(0);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="fly-scheme-form">
        {mode === 'lines' ? (
          <>
            <label>
              First line
              <select
                value={first}
                onChange={(e) => {
                  setFirst(e.target.value);
                  setRoute(0);
                }}
              >
                <option value="">Choose a stock</option>
                {stocks.map((s) => (
                  <option key={s.path} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Second line
              <select
                value={second}
                onChange={(e) => {
                  setSecond(e.target.value);
                  setRoute(0);
                }}
              >
                <option value="">Choose a stock</option>
                {stocks.map((s) => (
                  <option key={s.path} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : (
          <label>
            Target genotype
            <input
              className="fly-genotype-input"
              placeholder="UAS-Tl.10b ; UAS-PGRP-LC.a"
              value={target}
              onChange={(e) => {
                setTarget(e.target.value);
                setRoute(0);
              }}
            />
          </label>
        )}
        <label>
          Temperature
          <select
            value={String(temperature)}
            onChange={(e) => {
              setTemperature(Number(e.target.value) as Temperature);
            }}
          >
            {TEMPERATURES.map((t) => (
              <option key={t} value={String(t)}>
                {t} °C
              </option>
            ))}
          </select>
        </label>
        <label>
          Recombination (%)
          <input
            type="number"
            min="0.05"
            max="50"
            step="0.5"
            value={rate}
            onChange={(e) => {
              setRate(e.target.value);
            }}
          />
        </label>
      </div>

      {found !== null && <Comparison found={found} />}

      {result === null && (
        <p className="hint">
          {mode === 'lines'
            ? 'Choose two lines to see whether they can be put together by crossing alone.'
            : 'Write a target genotype, X ; 2 ; 3 ; 4, with a slash between the two copies.'}
        </p>
      )}
      {result !== null && !isScheme(result) && <p className="notice">{result.reason}</p>}

      {shown !== null && (
        <>
          <div className="fly-bar">
            {routes.length > 1 && (
              <div className="ribbon-tabs" role="tablist" aria-label="Routes">
                {routes.map((r, i) => (
                  <button
                    key={i}
                    type="button"
                    role="tab"
                    aria-selected={i === Math.min(route, routes.length - 1)}
                    onClick={() => {
                      setRoute(i);
                    }}
                  >
                    {r.generations} generations
                    {r.confirmations === 0
                      ? ', by sight'
                      : `, ${String(r.confirmations)} to confirm`}
                  </button>
                ))}
              </div>
            )}
            <span className="fly-spacer" />
            <button type="button" onClick={() => void save()}>
              Save as a line plan
            </button>
          </div>
          <p className="fly-scheme-target">
            Target <GenotypeView genotype={shown.target} compact />{' '}
            <span className="hint">{formatGenotype(shown.target)}</span>
          </p>
          <Summary scheme={shown} />
          {note !== null && (
            <p className="hint" role="status">
              {note}
            </p>
          )}
          <Steps scheme={shown} />
          <details className="fly-scheme-words">
            <summary>The scheme in words</summary>
            <pre>{describeScheme(shown)}</pre>
          </details>
        </>
      )}
    </section>
  );
}
