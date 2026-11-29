/**
 * "Add a paper" on a mind map and "Add to mind map" on a PDF: the assistant
 * reads the paper with the map's outline, and its answer becomes suggested
 * cards on the map. A map open in the editor takes them straight in; one
 * that is not is changed in its file. Either way the map then opens.
 */
import type { AssistantActionSpec, AssistantRequest, DirEntry, ModuleContext } from '@core/api';
import { isCanvas, parseCanvas, serialiseCanvas, type CanvasDoc } from './canvasFile';
import { knownFigures } from './figures';
import { PAPER_SCHEMA, addPaper, mapOutline, parsePaperAnswer } from './paperToMap';

export const ADD_PAPER = 'mind-maps.addPaper';
export const ADD_TO_MAP = 'mind-maps.addToMap';

/** Maps open in the editor, taking a change to their cards straight in. */
const openMaps = new Map<string, (change: (doc: CanvasDoc) => CanvasDoc) => void>();

/** Called by the editor while a map is open in it. */
export function takeChanges(
  path: string,
  apply: (change: (doc: CanvasDoc) => CanvasDoc) => void,
): () => void {
  openMaps.set(path, apply);
  return () => {
    if (openMaps.get(path) === apply) openMaps.delete(path);
  };
}

/** Changes a map's cards: in the editor if it is open there, else in its file. */
export async function changeMap(
  ctx: ModuleContext,
  path: string,
  change: (doc: CanvasDoc) => CanvasDoc,
): Promise<void> {
  const open = openMaps.get(path);
  if (open) {
    open(change);
    return;
  }
  const doc = parseCanvas(await ctx.vault.readText(path));
  await ctx.vault.writeText(path, serialiseCanvas(change(doc)));
}

const fileName = (path: string) => path.split('/').pop() ?? path;
const folderOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
export const paperTitle = (pdf: string) => fileName(pdf).replace(/\.pdf$/i, '');

/** Files in the vault that pass `test`, not in hidden folders, nearest first. */
export async function findFiles(
  ctx: ModuleContext,
  test: (name: string) => boolean,
  depth = 6,
): Promise<DirEntry[]> {
  const found: DirEntry[] = [];
  const walk = async (folder: string, level: number): Promise<void> => {
    let entries: DirEntry[];
    try {
      entries = await ctx.vault.listDir(folder);
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDir) {
        if (level < depth) await walk(entry.path, level + 1);
      } else if (test(entry.name)) found.push(entry);
    }
  };
  await walk('', 0);
  return found;
}

const choices = (files: readonly DirEntry[], name: (path: string) => string) =>
  files
    .map((f) => ({ value: f.path, label: name(f.path), hint: folderOf(f.path) || 'Vault' }))
    .sort((a, b) => a.label.localeCompare(b.label));

/** What the assistant is asked, with the paper and the map. */
export async function paperRequest(
  ctx: ModuleContext,
  pdf: string,
  map: string,
): Promise<AssistantRequest> {
  const doc = parseCanvas(await ctx.vault.readText(map));
  const figures = await knownFigures(ctx, pdf);
  const title = paperTitle(pdf);
  const mapName = fileName(map).replace(/\.canvas\.json$/i, '');
  const lines = [
    `Add the paper "${title}" to my mind map "${mapName}".`,
    '',
    'Read the paper and give: a short summary, its main findings (three to six, each with its page), and the figures worth having on the map (at most six), each tied to the finding it supports.',
    'For each finding, say which card on my map it belongs under, by the card id in the outline below. If none fits, give a short title for a new branch instead. Say which card the paper as a whole relates to most, if any.',
    'For a figure, give its page and where it is on that page as fractions from the top left (x, y, w, h), with a little room around it, and a caption starting with its label, such as "Fig. 2". If a figure is one already chosen below, give its picture path as known instead.',
    'Use only what the paper says. Keep the wording plain and short.',
    '',
    'The map now, one card per line (id: title, and the cards it is under):',
    mapOutline(doc),
  ];
  if (figures.length > 0) {
    lines.push(
      '',
      'Figures already chosen from this paper:',
      ...figures.map(
        (f) => `- ${f.path} (page ${String(f.page)})${f.text !== '' ? `: ${f.text}` : ''}`,
      ),
    );
  }
  return {
    question: lines.join('\n'),
    brief: `Add "${title}" to the map "${mapName}".`,
    attach: [{ kind: 'pdf', title, path: pdf }],
    answer: {
      describe: 'what to add to the map',
      schema: PAPER_SCHEMA,
      async use(value) {
        const answer = parsePaperAnswer(value);
        if (answer === null) throw new Error('Nothing came back to add to the map.');
        await changeMap(ctx, map, (current) => addPaper(current, answer, pdf, title));
        await ctx.app.open(map);
        return undefined;
      },
    },
  };
}

/** "Add a paper" on a map: choose a PDF from the vault. */
export function addPaperAction(ctx: ModuleContext): AssistantActionSpec {
  return {
    id: ADD_PAPER,
    label: 'Add a paper',
    where: 'canvas',
    shows: (target) => isCanvas(target.path),
    async ask(target) {
      const pdfs = await findFiles(ctx, (name) => name.toLowerCase().endsWith('.pdf'));
      if (pdfs.length === 0) throw new Error('There are no PDFs in this vault yet.');
      const pdf = await ctx.app.choose({
        title: 'Add a paper to this map',
        label: 'Paper',
        options: choices(pdfs, paperTitle),
      });
      return pdf === null ? null : paperRequest(ctx, pdf, target.path);
    },
  };
}

/** "Add to mind map" on a PDF: choose a map. */
export function addToMapAction(ctx: ModuleContext): AssistantActionSpec {
  return {
    id: ADD_TO_MAP,
    label: 'Add to mind map',
    where: 'pdf',
    shows: (target) => target.path.toLowerCase().endsWith('.pdf'),
    async ask(target) {
      const maps = await findFiles(ctx, isCanvas);
      if (maps.length === 0) throw new Error('Make a canvas first, from a notebook menu.');
      const map = await ctx.app.choose({
        title: `Add ${paperTitle(target.path)} to a mind map`,
        label: 'Mind map',
        options: choices(maps, (p) => fileName(p).replace(/\.canvas\.json$/i, '')),
      });
      return map === null ? null : paperRequest(ctx, target.path, map);
    },
  };
}
