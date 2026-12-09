import { useEffect, useState } from 'react';
import type { ModuleContext, VaultItem } from '@core/api';
import { readManuscript, type ManuscriptInfo } from './manuscripts';
import {
  attachSection,
  canvasLabel,
  createSection,
  createWriting,
  findCanvasPaths,
  readChapterSummaries,
  SECTION,
  WRITING,
  type ChapterSummary,
} from './workspace';
import { SectionDesk } from './SectionDesk';
import './writing.css';

export function WritingWorkspace({
  ctx,
  path,
  combined = false,
}: {
  ctx: ModuleContext;
  path: string | null;
  combined?: boolean;
}) {
  const [items, setItems] = useState<VaultItem[]>([]);
  const [canvases, setCanvases] = useState<string[]>([]);
  const [chapters, setChapters] = useState<ChapterSummary[]>([]);
  const [manuscript, setManuscript] = useState(path ?? '');
  const [info, setInfo] = useState<ManuscriptInfo | null>(null);
  const [section, setSection] = useState('');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('paper');
  const [sectionTitle, setSectionTitle] = useState('');
  const [existing, setExisting] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let live = true;
    let request = 0;
    const load = async () => {
      const token = ++request;
      try {
        // items() waits for reported file changes to finish indexing.
        const [all, foundCanvases] = await Promise.all([ctx.app.items(), findCanvasPaths(ctx)]);
        const next = manuscript ? await readManuscript(ctx, manuscript) : null;
        const summary = next ? await readChapterSummaries(ctx, next.parts) : [];
        if (live && token === request) {
          setItems(all);
          setCanvases(foundCanvases);
          setInfo(next);
          setChapters(summary);
        }
      } catch (err) {
        if (live && token === request) setError(String(err));
      }
    };
    // File notifications can arrive after the first read of a newly created section.
    const watching = ctx.vault.watch(() => {
      void load();
    });
    void load();
    return () => {
      live = false;
      watching.dispose();
    };
  }, [ctx, manuscript, revision]);
  const act = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
      setRevision((n) => n + 1);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="writing-workspace">
      <p className="hint">
        Plan thesis and paper sections, then keep source evidence and analysis runs beside your
        writing. Linked research stays out of the exported prose.
      </p>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      <label className="label">
        Manuscript
        <select
          value={manuscript}
          onChange={(e) => {
            setManuscript(e.target.value);
            setSection('');
            setInfo(null);
          }}
        >
          <option value="">Choose a manuscript</option>
          {items
            .filter((i) => i.type === 'manuscript')
            .map((i) => (
              <option key={i.path} value={i.path}>
                {i.title}
              </option>
            ))}
        </select>
      </label>
      <details>
        <summary>New thesis or paper</summary>
        <div className="writing-new">
          <label className="label">
            Manuscript title
            <input
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
              }}
            />
          </label>
          <label className="label">
            Writing type
            <select
              value={kind}
              onChange={(e) => {
                setKind(e.target.value);
              }}
            >
              <option value="paper">Research paper</option>
              <option value="thesis">Thesis</option>
            </select>
          </label>
          <button
            type="button"
            disabled={busy || !title.trim()}
            onClick={() =>
              void act(async () => {
                const created = await createWriting(ctx, title, kind);
                if (created)
                  await ctx.app.openView(combined ? 'references.writing' : WRITING, created);
              })
            }
          >
            Create manuscript
          </button>
        </div>
      </details>
      {info && (
        <>
          <div className="actions">
            <button type="button" className="quiet" onClick={() => void ctx.app.open(info.path)}>
              Open manuscript
            </button>
            <button
              type="button"
              className="quiet"
              onClick={() =>
                void ctx.app.openView(
                  combined ? 'references.overview' : 'manuscript.overview',
                  info.path,
                )
              }
            >
              Word counts and export
            </button>
          </div>
          {chapters.length > 0 &&
            (() => {
              const totalWords = chapters.reduce((sum, c) => sum + c.words, 0);
              const totalTarget = chapters.reduce((sum, c) => sum + (c.wordTarget ?? 0), 0);
              const completeCount = chapters.filter((c) => c.status === 'complete').length;
              const pct =
                totalTarget > 0
                  ? Math.min(100, Math.round((totalWords / totalTarget) * 100))
                  : null;
              return (
                <section className="writing-cockpit" aria-label="Chapter progress">
                  <div className="writing-cockpit-stats">
                    <span>
                      <strong>{totalWords.toLocaleString('en-GB')}</strong>
                      {totalTarget > 0
                        ? ` / ${totalTarget.toLocaleString('en-GB')} words (${String(pct)}%)`
                        : ' words'}
                    </span>
                    <span className="hint">
                      {completeCount} of {chapters.length} complete
                    </span>
                  </div>
                  {pct !== null && (
                    <div className="writing-progress-track" aria-hidden="true">
                      <div className="writing-progress-fill" style={{ width: `${String(pct)}%` }} />
                    </div>
                  )}
                  <div className="writing-cockpit-table-wrap">
                    <table className="writing-cockpit-table">
                      <thead>
                        <tr>
                          <th>Chapter</th>
                          <th>Status</th>
                          <th>Words</th>
                          <th>Sources</th>
                          <th>Mind map</th>
                          <th>Open</th>
                        </tr>
                      </thead>
                      <tbody>
                        {chapters.map((ch, idx) => (
                          <tr
                            key={`${ch.target}-${String(idx)}`}
                            className={section === ch.path ? 'active' : undefined}
                          >
                            <td>
                              <span className="writing-chapter-select">{ch.title}</span>
                            </td>
                            <td>
                              <span className={`writing-status status-${ch.status}`}>
                                {ch.status}
                              </span>
                            </td>
                            <td>
                              {ch.words.toLocaleString('en-GB')}
                              {ch.wordTarget !== null
                                ? ` / ${ch.wordTarget.toLocaleString('en-GB')}`
                                : ''}
                            </td>
                            <td className="hint">
                              {[
                                ch.evidenceCount > 0 ? `${String(ch.evidenceCount)} ev` : '',
                                ch.analysesCount > 0 ? `${String(ch.analysesCount)} run` : '',
                                ch.citationsCount > 0 ? `${String(ch.citationsCount)} cit` : '',
                              ]
                                .filter(Boolean)
                                .join(' · ') || 'None'}
                            </td>
                            <td>
                              {ch.mindMap ? (
                                <button
                                  type="button"
                                  className="quiet"
                                  onClick={() => void ctx.app.open(ch.mindMap)}
                                >
                                  {canvasLabel(ch.mindMap)}
                                </button>
                              ) : (
                                <span className="hint">None</span>
                              )}
                            </td>
                            <td>
                              {ch.path ? (
                                <button
                                  type="button"
                                  className="quiet"
                                  onClick={() => void ctx.app.open(ch.path ?? '')}
                                >
                                  Draft
                                </button>
                              ) : (
                                <span className="hint">Missing</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              );
            })()}
          <div className="writing-layout">
            <section aria-label="Writing sections">
              <h2>{info.title}</h2>
              {info.parts.length === 0 && <p className="hint">Add your first section below.</p>}
              {info.parts.map((part, n) => (
                <button
                  type="button"
                  className="writing-section quiet"
                  key={`${part.target}-${String(n)}`}
                  aria-pressed={section === part.path}
                  disabled={!part.path}
                  onClick={() => {
                    setSection(part.path ?? '');
                  }}
                >
                  <span>
                    {n + 1}. {part.title}
                  </span>
                  <small>
                    {part.path ? `${String(part.words)} words` : 'Page not created yet'}
                  </small>
                </button>
              ))}
              <label className="label">
                New section title
                <input
                  value={sectionTitle}
                  onChange={(e) => {
                    setSectionTitle(e.target.value);
                  }}
                />
              </label>
              <button
                type="button"
                disabled={busy || !sectionTitle.trim()}
                onClick={() =>
                  void act(async () => {
                    await createSection(ctx, manuscript, sectionTitle);
                    await ctx.app.openView(combined ? 'references.writing' : WRITING, manuscript);
                  })
                }
              >
                Add section
              </button>
              <details>
                <summary>Add an existing section</summary>
                <label className="label">
                  Existing section
                  <select
                    value={existing}
                    onChange={(e) => {
                      setExisting(e.target.value);
                    }}
                  >
                    <option value="">Choose a section</option>
                    {items
                      .filter(
                        (i) => i.type === SECTION && !info.parts.some((p) => p.path === i.path),
                      )
                      .map((i) => (
                        <option key={i.path} value={i.path}>
                          {i.title}
                        </option>
                      ))}
                  </select>
                </label>
                <button
                  type="button"
                  disabled={busy || !existing}
                  onClick={() => void act(() => attachSection(ctx, manuscript, existing))}
                >
                  Link section
                </button>
              </details>
            </section>
            {section ? (
              <SectionDesk
                key={section}
                ctx={ctx}
                path={section}
                items={items}
                canvases={canvases}
              />
            ) : (
              <p className="hint">Choose a section to plan its aim and attach evidence.</p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
