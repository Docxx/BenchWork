import { useEffect, useState } from 'react';
import type { ChoicePrompt, TextPrompt } from '../state/appStore';
import { useApp } from './AppStoreContext';

/** A module's question, such as the name for a new project. */
export function TextPromptDialog() {
  const prompt = useApp((s) => s.textPrompt);
  if (prompt === null) return null;
  // Keyed so each question starts with its own text.
  return <PromptForm key={`${prompt.title}\n${prompt.initial}`} prompt={prompt} />;
}

function PromptForm({ prompt }: { prompt: TextPrompt }) {
  const answerText = useApp((s) => s.answerText);
  const [value, setValue] = useState(prompt.initial);

  return (
    <form
      className="floating-dialog confirm"
      role="dialog"
      aria-label={prompt.title}
      onSubmit={(e) => {
        e.preventDefault();
        answerText(value);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          answerText(null);
        }
      }}
    >
      <h2 className="dialog-title">{prompt.title}</h2>
      <label className="field">
        <span className="label">{prompt.label}</span>
        <input
          // The question was asked on purpose, so it takes focus.
          autoFocus
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
          }}
        />
      </label>
      <div className="actions">
        <button type="submit" disabled={value.trim() === ''}>
          OK
        </button>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            answerText(null);
          }}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

/** A module asking the person to choose, such as which paper to add to a map. */
export function ChoicePromptDialog() {
  const prompt = useApp((s) => s.choicePrompt);
  if (prompt === null) return null;
  return <ChoiceForm key={prompt.title} prompt={prompt} />;
}

function ChoiceForm({ prompt }: { prompt: ChoicePrompt }) {
  const answer = useApp((s) => s.answerChoice);
  const [filter, setFilter] = useState('');
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = prompt.options.filter((o) => {
    const text = `${o.label} ${o.hint ?? ''}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  return (
    <div
      className="floating-dialog confirm choice-dialog"
      role="dialog"
      aria-label={prompt.title}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          answer(null);
        }
      }}
    >
      <h2 className="dialog-title">{prompt.title}</h2>
      <label className="field">
        <span className="label">{prompt.label}</span>
        <input
          // The question was asked on purpose, so it takes focus.
          autoFocus
          value={filter}
          placeholder="Type to narrow the list"
          onChange={(e) => {
            setFilter(e.target.value);
          }}
          onKeyDown={(e) => {
            const first = shown[0];
            if (e.key === 'Enter' && first) {
              e.preventDefault();
              answer(first.value);
            }
          }}
        />
      </label>
      {shown.length === 0 ? (
        <p className="hint">Nothing matches.</p>
      ) : (
        <ul className="choice-list" aria-label={prompt.label}>
          {shown.slice(0, 50).map((o) => (
            <li key={o.value}>
              <button
                type="button"
                className="quiet"
                onClick={() => {
                  answer(o.value);
                }}
              >
                <span>{o.label}</span>
                {o.hint !== undefined && <span className="hint">{o.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="actions">
        <button
          type="button"
          className="quiet"
          onClick={() => {
            answer(null);
          }}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

/** A module asking to move a file to the Recycle Bin: nothing goes without a yes here. */
export function RecyclePromptDialog() {
  const prompt = useApp((s) => s.recyclePrompt);
  const answer = useApp((s) => s.answerRecycle);
  if (prompt === null) return null;
  return (
    <div
      className="floating-dialog confirm"
      role="alertdialog"
      aria-label={`Delete ${prompt.name}?`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          answer(false);
        }
      }}
    >
      <h2 className="dialog-title">Delete {prompt.name}?</h2>
      <p>Its file goes to the Recycle Bin, so you can get it back from there.</p>
      <div className="actions">
        <button
          type="button"
          className="danger"
          onClick={() => {
            answer(true);
          }}
        >
          Delete
        </button>
        <button
          type="button"
          className="quiet"
          // The safe choice takes focus.
          autoFocus
          onClick={() => {
            answer(false);
          }}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

/** Commands, tools and pages to jump to by name. Opened with Ctrl+K or the Jump button. */
export function CommandList({ onClose }: { onClose: () => void }) {
  const commands = useApp((s) => s.commands);
  const pageViews = useApp((s) => s.pageViews);
  const runCommand = useApp((s) => s.runCommand);
  const openModuleView = useApp((s) => s.openModuleView);
  const openPath = useApp((s) => s.openPath);
  const recentPages = useApp((s) => s.recentPages);
  const [query, setQuery] = useState('');
  const [pages, setPages] = useState<{ path: string; title: string }[]>([]);

  useEffect(() => {
    let live = true;
    void recentPages(200)
      .then((found) => {
        if (live) setPages(found.map((p) => ({ path: p.path, title: p.title })));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [recentPages]);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const entries: { key: string; label: string; kind: string; detail?: string; run: () => void }[] =
    [
      ...commands.map((c) => ({
        key: `cmd:${c.id}`,
        label: c.title,
        kind: 'Command',
        run: () => {
          onClose();
          void runCommand(c.id, { folder: null });
        },
      })),
      ...pageViews
        .filter((v) => v.tool !== undefined)
        .map((v) => ({
          key: `tool:${v.id}`,
          label: v.title,
          kind: 'Tool',
          ...(v.tool?.hint ? { detail: v.tool.hint } : {}),
          run: () => {
            onClose();
            void openModuleView(v.id);
          },
        })),
      ...pages.map((p) => ({
        key: `page:${p.path}`,
        label: p.title,
        kind: 'Page',
        detail: p.path.split('/').slice(0, -1).join(' › '),
        run: () => {
          onClose();
          void openPath(p.path);
        },
      })),
    ];

  const shown = entries
    .filter((entry) => {
      const hay = `${entry.label} ${entry.detail ?? ''} ${entry.kind}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .slice(0, 40);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return (
    <div className="floating-dialog confirm command-list" role="dialog" aria-label="Commands">
      <input
        // Opened on purpose with Ctrl+K or Jump, so it takes focus.
        autoFocus
        aria-label="Find a command"
        placeholder="Jump to a page, tool, or command…"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && shown[0]) shown[0].run();
        }}
      />
      {shown.length === 0 ? (
        <p className="hint">
          {entries.length === 0
            ? 'Modules that are on have no commands.'
            : 'Nothing matches that search.'}
        </p>
      ) : (
        <ul className="template-list" aria-label="Commands found">
          {shown.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                className="command-entry"
                onClick={() => {
                  item.run();
                }}
              >
                <span className="command-entry-main">
                  <span>{item.label}</span>
                  {item.detail && <span className="hint">{item.detail}</span>}
                </span>
                <span className="command-entry-kind">{item.kind}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
