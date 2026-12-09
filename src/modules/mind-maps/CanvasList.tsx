import { useEffect, useState } from 'react';
import type { DirEntry, ModuleContext } from '@core/api';
import { starterCanvas, starters } from './boardTools';
import { CANVAS_ENDING, emptyCanvas, isCanvas, serialiseCanvas } from './canvasFile';

/** How deep into folders to look for canvases. */
const DEPTH = 6;

/** Makes an empty canvas in `folder` and opens it. */
export async function createCanvas(
  ctx: ModuleContext,
  folder: string,
  name: string,
  doc = emptyCanvas(),
): Promise<void> {
  const file = await ctx.vault.freeName(folder, name.trim(), CANVAS_ENDING);
  const path = folder === '' ? file : `${folder}/${file}`;
  await ctx.vault.createNew(path, serialiseCanvas(doc));
  await ctx.app.open(path);
}

/** Every canvas in the vault, newest change first. BenchWork's own folders are skipped. */
export async function findCanvases(ctx: ModuleContext): Promise<DirEntry[]> {
  const found: DirEntry[] = [];
  const walk = async (folder: string, depth: number): Promise<void> => {
    let entries: DirEntry[];
    try {
      entries = await ctx.vault.listDir(folder);
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDir) {
        if (depth < DEPTH) await walk(entry.path, depth + 1);
      } else if (isCanvas(entry.name)) {
        found.push(entry);
      }
    }
  };
  await walk('', 0);
  return found.sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0));
}

/** The name a canvas shows as: its file name without the ending. */
export function canvasName(path: string): string {
  const base = path.split('/').at(-1) ?? path;
  return base.slice(0, base.length - CANVAS_ENDING.length);
}

export type CanvasSort = 'name' | 'recent';

/** The folder a canvas lives in, formatted with chevrons, or "The vault" at the root. */
export function canvasFolder(path: string): string {
  const folder = path.split('/').slice(0, -1).join(' › ');
  return folder === '' ? 'The vault' : folder;
}

/** Sorts canvases by natural name order (`01`, `02`, `10`) or most recently changed. */
export function sortCanvases(entries: readonly DirEntry[], by: CanvasSort): DirEntry[] {
  const copy = [...entries];
  if (by === 'recent') {
    return copy.sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0));
  }
  return copy.sort((a, b) =>
    canvasName(a.path).localeCompare(canvasName(b.path), undefined, {
      numeric: true,
      sensitivity: 'base',
    }),
  );
}

/** Groups canvases by folder, preserving folder natural order and item order inside each group. */
export function groupCanvases(
  entries: readonly DirEntry[],
): { folder: string; items: DirEntry[] }[] {
  const map = new Map<string, DirEntry[]>();
  for (const entry of entries) {
    const folder = canvasFolder(entry.path);
    const list = map.get(folder) ?? [];
    list.push(entry);
    map.set(folder, list);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
    .map(([folder, items]) => ({ folder, items }));
}

/** Every canvas in one place, and a way to start a new one. */
export function CanvasList({ ctx }: { ctx: ModuleContext }) {
  const [canvases, setCanvases] = useState<DirEntry[] | null>(null);
  const [notebooks, setNotebooks] = useState<string[]>([]);
  const [folder, setFolder] = useState('');
  const [name, setName] = useState('');
  const [template, setTemplate] = useState<keyof typeof starters | ''>('');
  const [sortBy, setSortBy] = useState<CanvasSort>('name');
  const [grouped, setGrouped] = useState(false);
  const [reads, setReads] = useState(0);

  useEffect(() => {
    let current = true;
    void Promise.all([findCanvases(ctx), ctx.vault.listDir('')]).then(([found, top]) => {
      if (!current) return;
      setCanvases(found);
      const folders = top.filter((e) => e.isDir && !e.name.startsWith('.')).map((e) => e.path);
      setNotebooks(folders);
      setFolder((f) => (f === '' || !folders.includes(f) ? (folders[0] ?? '') : f));
    });
    return () => {
      current = false;
    };
  }, [ctx, reads]);

  useEffect(() => {
    const watching = ctx.vault.watch((change) => {
      if (change.paths.some(isCanvas)) setReads((n) => n + 1);
    });
    return () => {
      watching.dispose();
    };
  }, [ctx]);

  /** Renames a canvas, keeping it a canvas. */
  const rename = async (path: string) => {
    const typed = await ctx.app.askText({
      title: 'Rename mind map',
      label: 'Name',
      initial: canvasName(path),
    });
    const title = typed?.trim() ?? '';
    if (title === '' || title === canvasName(path)) return;
    if ((await ctx.app.renameItem(path, `${title}${CANVAS_ENDING}`)) !== null) {
      setReads((n) => n + 1);
    }
  };
  const create = () => {
    if (name.trim() === '') return;
    void createCanvas(ctx, folder, name, starterCanvas(name.trim(), template)).then(() => {
      setName('');
    });
  };

  const ordered = canvases ? sortCanvases(canvases, sortBy) : null;
  const groups = ordered && grouped ? groupCanvases(ordered) : null;

  const renderCard = (c: DirEntry) => (
    <li key={c.path}>
      <button type="button" onClick={() => void ctx.app.open(c.path)}>
        <span className="canvas-file-name">{canvasName(c.path)}</span>
        {!grouped && <span className="hint">{c.path.split('/').slice(0, -1).join(' › ')}</span>}
      </button>
      <span className="canvas-file-actions">
        <button
          type="button"
          className="quiet"
          aria-label={`Rename ${canvasName(c.path)}`}
          onClick={() => void rename(c.path)}
        >
          Rename
        </button>
        <button
          type="button"
          className="quiet"
          aria-label={`Delete ${canvasName(c.path)}`}
          onClick={() =>
            void ctx.app.askToRecycle({ path: c.path, name: canvasName(c.path) }).then((gone) => {
              if (gone) setReads((n) => n + 1);
            })
          }
        >
          Delete
        </button>
      </span>
    </li>
  );

  return (
    <div className="canvas-list">
      <form
        className="canvas-new"
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <label>
          Name
          <input
            value={name}
            placeholder="Project ideas"
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
        </label>
        <label>
          In
          <select
            value={folder}
            onChange={(e) => {
              setFolder(e.target.value);
            }}
          >
            {notebooks.length === 0 && <option value="">The vault</option>}
            {notebooks.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          Template
          <select
            value={template}
            onChange={(e) => {
              setTemplate(e.target.value as typeof template);
            }}
          >
            <option value="">Blank board</option>
            {Object.keys(starters).map((key) => (
              <option key={key}>{key}</option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={name.trim() === ''}>
          New canvas
        </button>
      </form>

      {ordered !== null && ordered.length > 0 && (
        <div className="canvas-list-controls" role="toolbar" aria-label="Canvas list order">
          <div className="canvas-sort-toggle" role="group" aria-label="Sort canvases">
            <button
              type="button"
              className="quiet"
              aria-pressed={sortBy === 'name'}
              onClick={() => {
                setSortBy('name');
              }}
            >
              Name
            </button>
            <button
              type="button"
              className="quiet"
              aria-pressed={sortBy === 'recent'}
              onClick={() => {
                setSortBy('recent');
              }}
            >
              Recent
            </button>
          </div>
          <label className="canvas-group-toggle">
            <input
              type="checkbox"
              checked={grouped}
              onChange={(e) => {
                setGrouped(e.target.checked);
              }}
            />
            Group by folder
          </label>
        </div>
      )}

      {ordered === null ? (
        <p className="hint">Looking for canvases…</p>
      ) : ordered.length === 0 ? (
        <p className="hint">No canvases yet. Name one above to start.</p>
      ) : groups !== null ? (
        <div className="canvas-groups">
          {groups.map((group) => (
            <section key={group.folder} className="canvas-group">
              <h3 className="canvas-group-head">{group.folder}</h3>
              <ul className="canvas-files">{group.items.map(renderCard)}</ul>
            </section>
          ))}
        </div>
      ) : (
        <ul className="canvas-files">{ordered.map(renderCard)}</ul>
      )}
    </div>
  );
}
