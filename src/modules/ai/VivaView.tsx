import { useState, useSyncExternalStore } from 'react';
import type { ModuleContext } from '@core/api';
import { readable } from './tools';
import type { SettingsStore } from './settings';
import { LENGTHS, MANNERS, mainAsked, type Manner, type Viva, type VivaSetup } from './viva';

const titleOf = (path: string) => (path.split('/').pop() ?? path).replace(/\.(md|pdf)$/i, '');

/** Every page and PDF in the vault Morgan may read, for choosing chapters. */
async function sourceFiles(ctx: ModuleContext, settings: SettingsStore): Promise<string[]> {
  const allowed = await settings.load();
  const found: string[] = [];
  const walk = async (folder: string, depth: number): Promise<void> => {
    const entries = await ctx.vault.listDir(folder).catch(() => []);
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDir) {
        if (depth < 10) await walk(entry.path, depth + 1);
      } else if (/\.(md|pdf)$/i.test(entry.path) && readable(entry.path, allowed)) {
        found.push(entry.path);
      }
    }
  };
  await walk('', 0);
  return found.sort((a, b) => a.localeCompare(b));
}

function Setup({
  ctx,
  viva,
  settings,
}: {
  ctx: ModuleContext;
  viva: Viva;
  settings: SettingsStore;
}) {
  const [sources, setSources] = useState<VivaSetup['sources']>([]);
  const [manner, setManner] = useState<Manner>('typical');
  const [questions, setQuestions] = useState<number>(10);
  const add = async () => {
    const files = (await sourceFiles(ctx, settings)).filter(
      (f) => !sources.some((s) => s.path === f),
    );
    if (files.length === 0) {
      ctx.app.notify('There are no more pages or PDFs to choose.');
      return;
    }
    const path = await ctx.app.choose({
      title: 'Add a chapter or source',
      label: 'Page or PDF',
      options: files.map((f) => ({
        value: f,
        label: titleOf(f),
        hint: f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '',
      })),
    });
    if (path !== null) setSources((s) => [...s, { path, title: titleOf(path) }]);
  };
  return (
    <section className="viva-card">
      <h2>Practise your viva</h2>
      <p className="hint">
        Morgan asks as an examiner would, one question at a time, from your chapters and notes, and
        pushes on weak answers. At the end you get a feedback page.
      </p>
      <h3>Chapters and sources</h3>
      {sources.length === 0 ? (
        <p className="hint">
          Choose your thesis chapters, and any runs, notes or papers to draw on.
        </p>
      ) : (
        <ul className="viva-sources">
          {sources.map((s) => (
            <li key={s.path}>
              <span>{s.title}</span>
              <button
                type="button"
                className="quiet"
                aria-label={`Remove ${s.title}`}
                onClick={() => {
                  setSources((all) => all.filter((x) => x.path !== s.path));
                }}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className="quiet"
        onClick={() => {
          void add();
        }}
      >
        Add a chapter or source
      </button>
      <div className="viva-options">
        <label>
          Examiner
          <select
            value={manner}
            onChange={(e) => {
              setManner(e.target.value as Manner);
            }}
          >
            {MANNERS.map((m) => (
              <option key={m.manner} value={m.manner}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Length
          <select
            value={questions}
            onChange={(e) => {
              setQuestions(Number(e.target.value));
            }}
          >
            {LENGTHS.map((n) => (
              <option key={n} value={n}>
                {n} main questions, about {n * 3} minutes
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="hint">
        The chapters are sent once and kept for the session, so later questions cost little. A
        30-minute viva usually costs $1 to $3 on Opus, less on Sonnet. The monthly limit applies.
      </p>
      <button
        type="button"
        disabled={sources.length === 0}
        onClick={() => {
          void viva.start({ sources, manner, questions });
        }}
      >
        Start the viva
      </button>
    </section>
  );
}

export function VivaView({
  ctx,
  viva,
  settings,
}: {
  ctx: ModuleContext;
  viva: Viva;
  settings: SettingsStore;
}) {
  const state = useSyncExternalStore(viva.subscribe, viva.snapshot);
  const [answer, setAnswer] = useState('');
  // A new question clears the box; a failed answer keeps it to send again.
  const [seen, setSeen] = useState(state.turns.length);
  if (state.turns.length !== seen) {
    setSeen(state.turns.length);
    setAnswer('');
  }
  const current = state.turns.at(-1);
  const setup = state.setup;

  if (state.phase === 'setup') {
    return (
      <div className="viva-view">
        {state.error && <p role="alert">{state.error}</p>}
        <Setup ctx={ctx} viva={viva} settings={settings} />
      </div>
    );
  }

  return (
    <div className="viva-view">
      <header className="viva-head">
        {setup && (
          <span className="hint">
            {state.phase === 'running' && current
              ? current.kind === 'main'
                ? `Question ${String(mainAsked(state.turns))} of ${String(setup.questions)}`
                : `Follow-up on question ${String(mainAsked(state.turns))}`
              : ''}
          </span>
        )}
      </header>
      <ol className="viva-turns">
        {state.turns.map((turn, i) => (
          <li key={i} className={turn.kind === 'follow-up' ? 'follow-up' : undefined}>
            <p className="viva-said">{turn.said}</p>
            {turn.from && (
              <p className="hint">From {turn.from.replace(/\s*\[S\d+(?:,\s*S\d+)*\]/g, '')}</p>
            )}
            {turn.answer !== null && <p className="viva-answer">{turn.answer}</p>}
          </li>
        ))}
      </ol>
      {state.error && (
        <p role="alert">
          {state.error}{' '}
          {state.turns.length === 0 && !state.busy && (
            <button
              type="button"
              className="quiet"
              onClick={() => {
                viva.reset();
              }}
            >
              Choose again
            </button>
          )}
        </p>
      )}
      {state.phase === 'running' && state.busy && (
        <p className="hint" role="status">
          {state.turns.length === 0 ? 'Reading your chapters…' : 'The examiner is thinking…'}{' '}
          <button
            type="button"
            className="quiet"
            onClick={() => {
              viva.stop();
            }}
          >
            Stop
          </button>
        </p>
      )}
      {state.phase === 'running' && current && current.answer === null && !state.busy && (
        <form
          className="viva-reply"
          onSubmit={(e) => {
            e.preventDefault();
            void viva.answer(answer);
          }}
        >
          <textarea
            aria-label="Your answer"
            placeholder="Answer as you would in the room…"
            rows={5}
            value={answer}
            onChange={(e) => {
              setAnswer(e.target.value);
            }}
          />
          <span className="viva-buttons">
            <button type="submit" disabled={answer.trim() === ''}>
              Answer
            </button>
            <button
              type="button"
              className="quiet"
              onClick={() => {
                void viva.finish(answer);
              }}
            >
              Finish and get feedback
            </button>
          </span>
        </form>
      )}
      {state.phase === 'running' && current && current.answer !== null && !state.busy && (
        <span className="viva-buttons">
          <button
            type="button"
            onClick={() => {
              void viva.answer(current.answer ?? '');
            }}
          >
            Send the answer again
          </button>
          <button
            type="button"
            className="quiet"
            onClick={() => {
              void viva.finish();
            }}
          >
            Finish and get feedback
          </button>
        </span>
      )}
      {state.phase === 'feedback' && (
        <p className="hint" role="status">
          The viva is over. Writing your feedback…
        </p>
      )}
      {state.phase === 'done' && (
        <section className="viva-card" aria-label="Feedback">
          <p role="status">Your feedback is saved in the Morgan folder.</p>
          <p className="hint">
            With Study Arcade on, Make flashcards on the feedback page turns its weak points into
            cards.
          </p>
          <span className="viva-buttons">
            {state.page !== null && (
              <button
                type="button"
                onClick={() => {
                  if (state.page !== null) void ctx.app.open(state.page);
                }}
              >
                Open the feedback
              </button>
            )}
            <button
              type="button"
              className="quiet"
              onClick={() => {
                viva.reset();
              }}
            >
              New viva
            </button>
          </span>
        </section>
      )}
    </div>
  );
}
