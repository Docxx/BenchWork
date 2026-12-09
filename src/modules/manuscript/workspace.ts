import type { DirEntry, ModuleContext, PageTypeSpec } from '@core/api';
import type { PartInfo } from './manuscripts';

export const WRITING = 'manuscript.workspace';
export const SECTION = 'writing-section';
export const STATUSES = ['planned', 'drafting', 'review', 'complete'];
const CANVAS_ENDING = '.canvas.json';

export function sectionType(): PageTypeSpec {
  return {
    type: SECTION,
    name: 'Writing section',
    fields: [
      { key: 'aim', label: 'Section aim', kind: 'text' },
      { key: 'status', label: 'Status', kind: 'choice', options: STATUSES },
      { key: 'wordTarget', label: 'Word target', kind: 'text' },
      { key: 'mindMap', label: 'Mind map', kind: 'text' },
      { key: 'evidence', label: 'Evidence notes', kind: 'links', linkType: 'evidence' },
      { key: 'analyses', label: 'Analysis runs', kind: 'links', linkType: 'analysis' },
    ],
  };
}

export async function createWriting(
  ctx: ModuleContext,
  title: string,
  kind: string,
): Promise<string | null> {
  if (!title.trim()) throw new Error('Add a manuscript title.');
  await ctx.vault.ensureDir('Writing');
  return ctx.app.createPage('Writing', title.trim(), 'manuscript', {
    properties: { manuscriptKind: kind },
    body: `# ${title.trim()}\n\n`,
  });
}

export async function attachSection(
  ctx: ModuleContext,
  manuscript: string,
  section: string,
): Promise<void> {
  const target = await ctx.app.linkTarget(section);
  const source = await ctx.vault.readText(manuscript);
  if (!source.includes(`[[${target}]]`))
    await ctx.app.appendToPage(manuscript, `\n- [[${target}]]\n`);
}

export async function createSection(
  ctx: ModuleContext,
  manuscript: string,
  title: string,
): Promise<string | null> {
  if (!title.trim()) throw new Error('Add a section title.');
  const parent = manuscript.includes('/') ? manuscript.slice(0, manuscript.lastIndexOf('/')) : '';
  const folder = parent ? `${parent}/Sections` : 'Sections';
  await ctx.vault.ensureDir(folder);
  const path = await ctx.app.createPage(folder, title.trim(), SECTION, {
    properties: { status: 'planned', wordTarget: '', evidence: [], analyses: [] },
    body: `# ${title.trim()}\n\n`,
  });
  if (path) await attachSection(ctx, manuscript, path);
  return path;
}

export function linkedPaths(value: unknown): string[] {
  return Array.isArray(value)
    ? value.flatMap((v) => (typeof v === 'string' ? [/^\[\[(.*?)\]\]$/.exec(v)?.[1] ?? v] : []))
    : [];
}

export async function saveSectionLinks(
  ctx: ModuleContext,
  section: string,
  data: {
    aim: string;
    status: string;
    wordTarget: string;
    mindMap?: string;
    evidence: string[];
    analyses: string[];
  },
): Promise<void> {
  if (!STATUSES.includes(data.status)) throw new Error('Choose a section status.');
  if (data.wordTarget && !/^\d+$/.test(data.wordTarget))
    throw new Error('Word target must be a whole number.');
  await ctx.app.setPageProperties(section, {
    ...data,
    ...(data.mindMap !== undefined ? { mindMap: data.mindMap.trim() } : {}),
    evidence: data.evidence.map((p) => `[[${p}]]`),
    analyses: data.analyses.map((p) => `[[${p}]]`),
  });
}

/** Every `.canvas.json` file in the vault, sorted naturally by name. */
export async function findCanvasPaths(ctx: ModuleContext, maxDepth = 6): Promise<string[]> {
  const found: string[] = [];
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
        if (depth < maxDepth) await walk(entry.path, depth + 1);
      } else if (entry.name.toLowerCase().endsWith(CANVAS_ENDING)) {
        found.push(entry.path);
      }
    }
  };
  await walk('', 0);
  return found.sort((a, b) =>
    canvasLabel(a).localeCompare(canvasLabel(b), undefined, { numeric: true, sensitivity: 'base' }),
  );
}

export function canvasLabel(path: string): string {
  const base = path.split('/').at(-1) ?? path;
  return base.toLowerCase().endsWith(CANVAS_ENDING)
    ? base.slice(0, base.length - CANVAS_ENDING.length)
    : base;
}

export interface ChapterSummary {
  target: string;
  path: string | null;
  title: string;
  words: number;
  wordTarget: number | null;
  status: string;
  mindMap: string;
  evidenceCount: number;
  analysesCount: number;
  citationsCount: number;
}

/** Counts Pandoc-style citation keys (`@key`) in a section's body. */
export function countCitations(text: string): number {
  const matches = text.match(/\[[^\]]*@[A-Za-z0-9_:.#$%&\-+?<>~/]+[^\]]*\]/g);
  return matches ? matches.length : 0;
}

/** Reads per-chapter progress and linked resources for the Thesis Cockpit. */
export async function readChapterSummaries(
  ctx: ModuleContext,
  parts: readonly PartInfo[],
): Promise<ChapterSummary[]> {
  return Promise.all(
    parts.map(async (part) => {
      if (!part.path) {
        return {
          target: part.target,
          path: null,
          title: part.title,
          words: 0,
          wordTarget: null,
          status: 'missing',
          mindMap: '',
          evidenceCount: 0,
          analysesCount: 0,
          citationsCount: 0,
        };
      }
      const props = (await ctx.app.pageProperties(part.path).catch(() => null)) ?? {};
      const rawTarget = props['wordTarget'];
      const parsedTarget =
        typeof rawTarget === 'number'
          ? rawTarget
          : typeof rawTarget === 'string' && /^\d+$/.test(rawTarget.trim())
            ? Number(rawTarget.trim())
            : null;
      const rawStatus = props['status'];
      const status =
        typeof rawStatus === 'string' && STATUSES.includes(rawStatus) ? rawStatus : 'planned';
      const rawMap = props['mindMap'];
      const mindMap = typeof rawMap === 'string' ? rawMap.trim() : '';
      return {
        target: part.target,
        path: part.path,
        title: part.title,
        words: part.words,
        wordTarget: parsedTarget && parsedTarget > 0 ? parsedTarget : null,
        status,
        mindMap,
        evidenceCount: linkedPaths(props['evidence']).length,
        analysesCount: linkedPaths(props['analyses']).length,
        citationsCount: countCitations(part.text),
      };
    }),
  );
}
