import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { AssistantSuggestion, ModuleContext } from '@core/api';
import type { ChangeShown, Conversation, Turn } from './conversation';
import { citedIds, splitCitations, type Source, type SourceBook } from './sources';
import { weekRequest } from './week';

/** `**bold**` as bold; everything else as plain text. */
function inline(text: string, key: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .map((piece, i) =>
      piece.startsWith('**') && piece.endsWith('**') && piece.length > 4 ? (
        <strong key={`${key}-${String(i)}`}>{piece.slice(2, -2)}</strong>
      ) : (
        piece
      ),
    );
}

function Cite({ source, onOpen }: { source: Source; onOpen: (s: Source) => void }) {
  return (
    <button
      type="button"
      className="ai-cite"
      title={`${source.title} (${source.path})`}
      aria-label={`Source: ${source.title}`}
      onClick={() => {
        onOpen(source);
      }}
    >
      {source.id.slice(1)}
    </button>
  );
}

/** One line of an answer, with its citations as small numbered buttons. */
function Line({
  text,
  book,
  onOpen,
}: {
  text: string;
  book: SourceBook;
  onOpen: (s: Source) => void;
}) {
  return (
    <>
      {splitCitations(text, book).map((part, i) =>
        'text' in part ? (
          <span key={i}>{inline(part.text, String(i))}</span>
        ) : 'source' in part ? (
          <Cite key={i} source={part.source} onOpen={onOpen} />
        ) : null,
      )}
    </>
  );
}

/** Paragraphs and `- ` lists, as the model is asked to write them. */
function Answer({
  text,
  book,
  onOpen,
}: {
  text: string;
  book: SourceBook;
  onOpen: (s: Source) => void;
}) {
  const blocks = text.split(/\n{2,}/).filter((b) => b.trim() !== '');
  return (
    <div className="ai-answer">
      {blocks.map((block, i) => {
        const lines = block.split('\n');
        const heading = /^#{1,6}\s+(.*)$/.exec(block.trim());
        if (heading && lines.length === 1) {
          return (
            <p key={i} className="ai-heading">
              {inline(heading[1] ?? '', String(i))}
            </p>
          );
        }
        if (lines.every((l) => /^\s*[-*] /.test(l))) {
          return (
            <ul key={i}>
              {lines.map((l, j) => (
                <li key={j}>
                  <Line text={l.replace(/^\s*[-*] /, '')} book={book} onOpen={onOpen} />
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i}>
            <Line text={block} book={book} onOpen={onOpen} />
          </p>
        );
      })}
    </div>
  );
}

/** A module's suggestion, such as a lab note, with its choices. */
function SuggestionView({
  suggestion,
  book,
  onOpen,
  onOpenPage,
}: {
  suggestion: AssistantSuggestion;
  book: SourceBook;
  onOpen: (s: Source) => void;
  onOpenPage: (path: string) => void;
}) {
  const [state, setState] = useState<
    | { kind: 'waiting' }
    | { kind: 'busy' }
    | { kind: 'done'; label: string; page: string | null }
    | { kind: 'failed'; message: string }
  >({ kind: 'waiting' });
  const items = suggestion.pick?.items ?? [];
  const [ticked, setTicked] = useState<boolean[]>(() => items.map(() => true));
  const chosen = items.length > 0 ? items.flatMap((_, i) => (ticked[i] ? [i] : [])) : [];
  const choose = (choice: AssistantSuggestion['choices'][number]) => {
    setState({ kind: 'busy' });
    choice.run(chosen).then(
      (page) => {
        setState({ kind: 'done', label: choice.label, page });
      },
      (err: unknown) => {
        setState({ kind: 'failed', message: err instanceof Error ? err.message : String(err) });
      },
    );
  };
  return (
    <section className="ai-suggestion" aria-label="Suggestion">
      <Answer text={suggestion.preview} book={book} onOpen={onOpen} />
      {suggestion.pick && state.kind !== 'done' && (
        <fieldset className="ai-pick">
          <legend>{suggestion.pick.label}</legend>
          {suggestion.pick.items.map((item, i) => (
            <label key={i}>
              <input
                type="checkbox"
                checked={ticked[i] ?? false}
                onChange={(e) => {
                  const next = [...ticked];
                  next[i] = e.target.checked;
                  setTicked(next);
                }}
              />
              {item}
            </label>
          ))}
        </fieldset>
      )}
      {suggestion.check && suggestion.check.length > 0 && (
        <div className="ai-check">
          <p className="hint">Check these, as they were hard to read:</p>
          <ul>
            {suggestion.check.map((word, i) => (
              <li key={i}>{word}</li>
            ))}
          </ul>
        </div>
      )}
      {state.kind === 'done' ? (
        <p className="hint" role="status">
          Done: {state.label}.{' '}
          {state.page !== null && (
            <button
              type="button"
              className="link"
              onClick={() => {
                if (state.page !== null) onOpenPage(state.page);
              }}
            >
              Open it
            </button>
          )}
        </p>
      ) : (
        <div className="ai-turn-actions">
          {suggestion.choices.map((choice, i) => (
            <button
              key={choice.label}
              type="button"
              className={i === 0 ? undefined : 'quiet'}
              disabled={state.kind === 'busy' || (items.length > 0 && chosen.length === 0)}
              onClick={() => {
                choose(choice);
              }}
            >
              {choice.label}
            </button>
          ))}
        </div>
      )}
      {state.kind === 'failed' && (
        <p className="notice" role="alert">
          {state.message}
        </p>
      )}
    </section>
  );
}

/** What Morgan changed in answering, each with Open and Undo. */
function ChangesView({
  changes,
  onOpenPage,
  onUndo,
}: {
  changes: ChangeShown[];
  onOpenPage: (path: string) => void;
  onUndo: (id: string) => void;
}) {
  return (
    <ul className="ai-changes" aria-label="Changes Morgan made">
      {changes.map((c) => (
        <li key={c.id}>
          <span className={c.undo === 'done' ? 'ai-change-undone' : undefined}>{c.summary}</span>
          {c.undo === 'done' && <small> · Undone</small>}
          {c.path !== null && c.undo !== 'done' && (
            <button
              type="button"
              className="link"
              onClick={() => {
                if (c.path !== null) onOpenPage(c.path);
              }}
            >
              Open
            </button>
          )}
          {c.undo === 'ready' && (
            <button
              type="button"
              className="link"
              onClick={() => {
                onUndo(c.id);
              }}
            >
              Undo
            </button>
          )}
          {c.problem !== null && (
            <small className="notice" role="alert">
              {c.problem}
            </small>
          )}
        </li>
      ))}
    </ul>
  );
}

function TurnView({
  turn,
  busy,
  book,
  onOpen,
  onOpenPage,
  onInsert,
  onUndo,
}: {
  turn: Turn;
  busy: boolean;
  book: SourceBook;
  onOpen: (s: Source) => void;
  onOpenPage: (path: string) => void;
  onInsert: (text: string) => void;
  onUndo: (id: string) => void;
}) {
  const cited = citedIds(turn.answer)
    .map((id) => book.get(id))
    .filter((s): s is Source => s !== undefined);
  const working = busy && !turn.done;
  return (
    <article className="ai-turn">
      {turn.label !== null && <p className="ai-label">{turn.label}</p>}
      {turn.brief !== null ? (
        <>
          <p className="ai-question">{turn.brief}</p>
          <details className="ai-full-question">
            <summary>What Morgan was asked</summary>
            <p>{turn.question}</p>
          </details>
        </>
      ) : (
        <p className="ai-question">{turn.question}</p>
      )}
      {turn.attached.length > 0 && (
        <p className="hint ai-attached">Sent with it: {turn.attached.join(', ')}</p>
      )}
      {working && turn.answer === '' && (
        <p className="ai-step" role="status">
          {turn.steps.at(-1) ?? 'Thinking…'}
        </p>
      )}
      {turn.answer !== '' && <Answer text={turn.answer} book={book} onOpen={onOpen} />}
      {turn.changes.length > 0 && (
        <ChangesView changes={turn.changes} onOpenPage={onOpenPage} onUndo={onUndo} />
      )}
      {turn.error !== null && (
        <p className="notice" role="alert">
          {turn.error}
        </p>
      )}
      {turn.done && turn.error === null && turn.suggestion !== null && (
        <SuggestionView
          suggestion={turn.suggestion}
          book={book}
          onOpen={onOpen}
          onOpenPage={onOpenPage}
        />
      )}
      {turn.done && turn.error === null && turn.handed && turn.suggestion === null && (
        <p className="hint" role="status">
          The answer is ready as a suggestion where you asked for it.
        </p>
      )}
      {turn.done && turn.error === null && !turn.handed && (
        <>
          {cited.length > 0 && (
            <ol className="ai-sources" aria-label="Sources">
              {cited.map((s) => (
                <li key={s.id} value={Number(s.id.slice(1))}>
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      onOpen(s);
                    }}
                  >
                    {s.title}
                  </button>
                </li>
              ))}
            </ol>
          )}
          {cited.length === 0 && turn.steps.length > 0 && (
            <p className="hint">No sources from your vault were cited.</p>
          )}
          <div className="ai-turn-actions">
            <button
              type="button"
              className="quiet"
              onClick={() => {
                onInsert(turn.answer.replace(/\s*\[S\d+(?:\s*,\s*S\d+)*\]/g, ''));
              }}
            >
              Insert at cursor
            </button>
          </div>
        </>
      )}
    </article>
  );
}

export function AskPanel({
  ctx,
  conversation,
  page,
}: {
  ctx: ModuleContext;
  conversation: Conversation;
  page: string | null;
}) {
  const state = useSyncExternalStore(conversation.subscribe, conversation.snapshot);
  const [question, setQuestion] = useState('');
  const draft = state.draft;
  // An action's question to change before sending lands in the box.
  const [seenDraft, setSeenDraft] = useState(draft);
  if (draft !== seenDraft) {
    setSeenDraft(draft);
    if (draft !== null) setQuestion(draft.question);
  }
  const [aboutPage, setAboutPage] = useState(true);
  const book = conversation.sources();
  // Keeps the newest question and what Morgan is doing in view.
  const end = useRef<HTMLDivElement>(null);
  const last = state.turns.at(-1);
  const following = `${String(state.turns.length)}|${String(last?.steps.length ?? 0)}|${String(last?.done ?? false)}`;
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [following]);

  const open = (source: Source) => {
    void ctx.app.open(source.path, source.heading ? { heading: source.heading } : undefined);
  };
  const submit = () => {
    const text = question.trim();
    if (text === '' || state.busy) return;
    setQuestion('');
    if (draft !== null) {
      void conversation.ask(text, null, draft);
      return;
    }
    void conversation.ask(text, aboutPage ? page : null);
  };

  return (
    <section className="ai-panel" aria-label="Morgan">
      {state.turns.length === 0 ? (
        <div className="ai-empty">
          <p className="hint">
            Ask about anything in your vault. Answers link to the notes they come from, and each
            conversation is saved in the Morgan folder.
          </p>
          <button
            type="button"
            className="quiet"
            disabled={state.busy}
            onClick={() => {
              conversation.start(weekRequest());
            }}
          >
            Summarise my week
          </button>
        </div>
      ) : (
        <div className="ai-turns">
          {state.turns.map((turn, i) => (
            <TurnView
              key={i}
              turn={turn}
              busy={state.busy}
              book={book}
              onOpen={open}
              onOpenPage={(path) => {
                void ctx.app.open(path);
              }}
              onUndo={(id) => {
                void conversation.undo(id);
              }}
              onInsert={(text) => {
                if (!ctx.app.insertText(text)) ctx.app.notify('Open a page to insert the answer.');
              }}
            />
          ))}
          <div ref={end} />
        </div>
      )}
      <form
        className="ai-ask"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <textarea
          aria-label="Question"
          placeholder="Ask Morgan…"
          rows={2}
          value={question}
          onChange={(e) => {
            setQuestion(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        {draft !== null && (
          <p className="hint ai-draft">
            {draft.label}
            {draft.attach && draft.attach.length > 0
              ? `, with ${draft.attach.map((a) => a.title).join(', ')}`
              : ''}
            . Change the question if you like, then ask.{' '}
            <button
              type="button"
              className="link"
              onClick={() => {
                conversation.dropDraft();
                setQuestion('');
              }}
            >
              Cancel
            </button>
          </p>
        )}
        <div className="ai-ask-row">
          {page !== null && draft === null && (
            <label className="ai-about">
              <input
                type="checkbox"
                checked={aboutPage}
                onChange={(e) => {
                  setAboutPage(e.target.checked);
                }}
              />
              About this page
            </label>
          )}
          <span className="ai-ask-buttons">
            {state.turns.length > 0 && !state.busy && (
              <>
                {state.page !== null && (
                  <button
                    type="button"
                    className="quiet"
                    onClick={() => {
                      if (state.page !== null) void ctx.app.open(state.page);
                    }}
                  >
                    Open saved page
                  </button>
                )}
                <button
                  type="button"
                  className="quiet"
                  onClick={() => {
                    conversation.reset();
                  }}
                >
                  New conversation
                </button>
              </>
            )}
            {state.busy ? (
              <button
                type="button"
                onClick={() => {
                  conversation.stop();
                }}
              >
                Stop
              </button>
            ) : (
              <button type="submit" disabled={question.trim() === ''}>
                Ask
              </button>
            )}
          </span>
        </div>
      </form>
    </section>
  );
}
