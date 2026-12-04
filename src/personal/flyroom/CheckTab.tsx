import { useState } from 'react';
import type { ModuleContext } from '@core/api';
import {
  checkRecords,
  countBySeverity,
  isIndexCandidate,
  SEVERITIES,
  SEVERITY_LABELS,
  type Finding,
  type Severity,
} from './check';
import { INDEX_PAGE, writeIndexPage } from './linesIndex';
import { today, useFly, type FlyStore } from './store';

/** Pages in the vault that may name lines, with their text, for comparing. */
async function indexPages(
  ctx: ModuleContext,
): Promise<{ path: string; title: string; text: string }[]> {
  const items = await ctx.app.items();
  const candidates = items.filter((i) => isIndexCandidate(i.title, i.path)).slice(0, 25);
  const pages = await Promise.all(
    candidates.map(async (i) => {
      try {
        return { path: i.path, title: i.title, text: await ctx.vault.readText(i.path) };
      } catch {
        return null;
      }
    }),
  );
  return pages.filter((p): p is { path: string; title: string; text: string } => p !== null);
}

function FindingCard({
  finding,
  store,
  ctx,
}: {
  finding: Finding;
  store: FlyStore;
  ctx: ModuleContext;
}) {
  const [done, setDone] = useState(false);
  const fix = finding.fix;
  return (
    <li className={`fly-finding ${finding.severity}`}>
      <p className="fly-finding-title">{finding.title}</p>
      <p className="fly-finding-detail">{finding.detail}</p>
      <p className="fly-finding-where">
        {finding.where.map((w) => (
          <button
            key={w.path}
            type="button"
            className="quiet"
            onClick={() => void ctx.app.open(w.path)}
          >
            {w.name}
          </button>
        ))}
        {fix?.kind === 'set' &&
          (done ? (
            <span className="hint" role="status">
              Done
            </span>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDone(true);
                void store.update(fix.path, fix.changes);
              }}
            >
              {fix.label}
            </button>
          ))}
      </p>
    </li>
  );
}

/**
 * Check records: run when asked, never on its own. It reads the stocks, the
 * crosses, the line plans and any page that names lines, and says where one
 * fact lives in two places, where the places disagree, and what a stand-in
 * could not find. Nothing is changed except by pressing a button on a
 * finding.
 */
export function CheckTab({ ctx, store }: { ctx: ModuleContext; store: FlyStore }) {
  const { stocks, crosses, lines } = useFly(store);
  const [found, setFound] = useState<Finding[] | null>(null);
  const [running, setRunning] = useState(false);
  const [ran, setRan] = useState('');
  const [pageCount, setPageCount] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const run = async () => {
    setRunning(true);
    setProblem(null);
    try {
      const pages = await indexPages(ctx);
      const day = today();
      setPageCount(pages.length);
      setFound(checkRecords({ stocks, crosses, lines, pages, day }));
      setRan(day);
    } catch (err: unknown) {
      setProblem(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const build = async () => {
    setNote(null);
    setProblem(null);
    try {
      const { path, did } = await writeIndexPage(ctx, stocks, today());
      setNote(
        did === 'refused'
          ? `${path} was written by hand, so it was left as it is. Delete it, or paste the index markers into it, and try again.`
          : did === 'made'
            ? `Made ${path} from ${String(stocks.length)} stocks.`
            : `Brought ${path} up to date from ${String(stocks.length)} stocks.`,
      );
      if (did !== 'refused') await ctx.app.open(path);
    } catch (err: unknown) {
      setProblem(err instanceof Error ? err.message : String(err));
    }
  };

  const counts = found === null ? null : countBySeverity(found);
  return (
    <section aria-label="Check records" className="fly-check">
      <div className="fly-bar">
        <button type="button" onClick={() => void run()} disabled={running}>
          {running ? 'Checking…' : found === null ? 'Check records' : 'Check again'}
        </button>
        <button type="button" className="quiet" onClick={() => void build()}>
          Build the fly lines page
        </button>
        <span className="fly-spacer" />
        {ran !== '' && (
          <span className="hint">
            {String(stocks.length)} stocks and {String(pageCount)}{' '}
            {pageCount === 1 ? 'page' : 'pages'} read
          </span>
        )}
      </div>
      <p className="hint">
        Nothing here runs on its own and nothing is changed unless you press a button on a finding.
        The fly lines page is built from the stocks, at {INDEX_PAGE}.
      </p>
      {problem !== null && (
        <p className="notice" role="alert">
          {problem}
        </p>
      )}
      {note !== null && (
        <p className="fly-note" role="status">
          {note}
        </p>
      )}
      {found !== null && counts !== null && (
        <>
          <p role="status" className="fly-check-summary">
            {found.length === 0
              ? 'Nothing to put right. Every fact has one home and the places agree.'
              : `${String(found.length)} ${found.length === 1 ? 'thing' : 'things'} to look at: ${SEVERITIES.filter(
                  (s) => counts[s] > 0,
                )
                  .map((s) => `${String(counts[s])} ${SEVERITY_LABELS[s].toLowerCase()}`)
                  .join(', ')}.`}
          </p>
          {SEVERITIES.filter((s) => counts[s] > 0).map((severity: Severity) => (
            <div key={severity} className="fly-findings">
              <h3>
                {SEVERITY_LABELS[severity]} <span className="hint">{counts[severity]}</span>
              </h3>
              <ul>
                {found
                  .filter((f) => f.severity === severity)
                  .map((f) => (
                    <FindingCard key={f.id} finding={f} store={store} ctx={ctx} />
                  ))}
              </ul>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
