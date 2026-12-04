import { useCallback, useEffect, useState } from 'react';
import type { ModuleContext } from '@core/api';
import { checkExperiment, suggestions, type Finding, type Suggestion } from './experimentCheck';
import { readExperiment, type Experiment } from './experiments';
import { bodyOf, worldOf } from './experimentWork';
import { useFly, type FlyStore } from './store';

interface Report {
  /** The page it was read from, so a stale report is not shown for a new page. */
  path: string;
  experiment: Experiment;
  findings: Finding[];
  offers: Suggestion[];
}

/**
 * The check, beside the page. It runs when the tab is open and the page
 * changes, never while you are only writing: close the tab and nothing here
 * looks at your notes. Anything it can read out of the note itself is
 * offered as a key to fill in, so the app does the typing.
 */
export function ExperimentWidget({
  ctx,
  store,
  page,
}: {
  ctx: ModuleContext;
  store: FlyStore;
  page: string | null;
}) {
  const snap = useFly(store);
  const [report, setReport] = useState<Report | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const note = page !== null && page.toLowerCase().endsWith('.md') ? page : null;

  const look = useCallback(async (): Promise<void> => {
    if (note === null) return;
    const properties = (await ctx.app.pageProperties(note)) ?? {};
    const text = await ctx.vault.readText(note).catch(() => '');
    const body = bodyOf(text);
    const experiment = readExperiment(note, properties, body);
    const world = await worldOf(ctx, snap);
    setReport({
      path: note,
      experiment,
      findings: checkExperiment(experiment, world),
      offers: suggestions(experiment, world, properties, body),
    });
  }, [ctx, note, snap]);

  useEffect(() => {
    let live = true;
    void Promise.resolve()
      .then(look)
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [look]);

  if (note === null) return <p className="hint">Open a note to check it.</p>;
  if (failed) return <p className="hint">This note could not be read.</p>;
  if (report === null || report.path !== note) return <p className="hint">Reading the note.</p>;

  const { experiment, findings, offers } = report;

  const fill = async () => {
    setSaving(true);
    try {
      const changes: Record<string, unknown> = {};
      for (const offer of offers) changes[offer.key] = offer.value;
      await ctx.app.setPageProperties(experiment.path, changes);
      ctx.app.notify(
        `Filled in ${String(offers.length)} ${offers.length === 1 ? 'key' : 'keys'} from the note.`,
      );
      await look();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fly-experiment-check">
      {findings.length === 0 ? (
        <p className="hint">Nothing to fix in this note.</p>
      ) : (
        <ul className="fly-findings">
          {findings.map((f) => (
            <li key={`${f.key}:${f.text}`} className={`fly-finding fly-finding-${f.severity}`}>
              <span className="fly-finding-key">{f.key}</span> {f.text}
            </li>
          ))}
        </ul>
      )}

      {offers.length > 0 && (
        <>
          <h4>The app can fill in</h4>
          <ul className="fly-offers">
            {offers.map((o) => (
              <li key={o.key}>
                <code>{o.key}</code>: {Array.isArray(o.value) ? o.value.join(' ') : String(o.value)}
                <span className="hint"> from {o.because}</span>
              </li>
            ))}
          </ul>
          <button type="button" className="quiet" disabled={saving} onClick={() => void fill()}>
            {saving ? 'Filling in' : `Fill in ${String(offers.length)}`}
          </button>
        </>
      )}

      {experiment.groups.length > 0 && (
        <>
          <h4>Groups read from the note</h4>
          <ul className="fly-groups">
            {experiment.groups.map((g, i) => (
              <li key={`${g.genotype}:${g.treatment}:${String(i)}`}>
                {g.genotype || 'genotype not given'}
                {g.treatment && ` on ${g.treatment}`}
                {g.n !== null && `, ${String(g.n)} flies`}
                {g.control && ' (control)'}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
