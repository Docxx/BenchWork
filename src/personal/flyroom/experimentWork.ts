/**
 * Experiments in the vault: reading them, checking them, and the page type
 * that gives their keys a place in Properties.
 *
 * Two kinds of note count as a record, because both are already written:
 * a page whose frontmatter says `type: experiment`, and a dated lab note
 * whose Work Done table has a row per group of flies. The second is read
 * without any keys at all, so old notes come in as they are.
 */

import type { AssistantToolSpec, ModuleContext, PageTypeSpec, VaultItem } from '@core/api';
import { checkExperiment, reportLines, suggestions, type World } from './experimentCheck';
import {
  ASSAYS,
  EXPERIMENT,
  FLY_EXPERIMENT,
  readExperiment,
  STATUSES,
  tableGroups,
  type Experiment,
} from './experiments';
import { LINE_KIND } from './lines';
import { CROSS_KIND, STOCK_KIND } from './records';

/** A page's text after its frontmatter. */
export function bodyOf(text: string): string {
  const match = /^﻿?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  return match ? text.slice(match[0].length) : text;
}

const RECORD = new RegExp(`\\.(?:${STOCK_KIND}|${CROSS_KIND}|${LINE_KIND})\\.yaml$`, 'i');

/** What the check compares an experiment's links against. */
export async function worldOf(
  ctx: ModuleContext,
  snap: { stocks: World['stocks']; lines: World['lines']; crosses: World['crosses'] },
): Promise<World> {
  const items = await ctx.app.items().catch((): VaultItem[] => []);
  return {
    stocks: snap.stocks,
    lines: snap.lines,
    crosses: snap.crosses,
    pages: items.filter((i) => !RECORD.test(i.path)).map((i) => ({ title: i.title, path: i.path })),
  };
}

/**
 * Whether a note is an experiment record: it says so, or it carries a table
 * of genotypes, treatments and how many flies, which is how the lab notes
 * record a day's groups. A table with no count of flies is as likely to be
 * an index of lines, so it is left alone.
 */
export function isRecord(type: string, body: string): boolean {
  if (type === EXPERIMENT || type === FLY_EXPERIMENT) return true;
  const { groups, counted } = tableGroups(body);
  return counted && groups.length > 0;
}

/** Templates and index pages are notes about experiments, not records of one. */
export function isAbout(path: string, properties: Record<string, unknown>): boolean {
  if (/^templates\//i.test(path)) return true;
  const tags = properties['tags'];
  const list = Array.isArray(tags) ? tags : [tags];
  return list.some((t) => typeof t === 'string' && /^#?index$/i.test(t.trim()));
}

/** Every experiment record in the vault, newest first. */
export async function loadExperiments(ctx: ModuleContext): Promise<Experiment[]> {
  const items = (await ctx.app.items()).filter(
    (i) => i.path.toLowerCase().endsWith('.md') && !RECORD.test(i.path),
  );
  const found: Experiment[] = [];
  for (const item of items) {
    // Typed pages are cheap to spot; the rest need their text read, so only
    // pages that could hold a table are looked at.
    const text = await ctx.vault.readText(item.path).catch(() => '');
    if (text === '') continue;
    const body = bodyOf(text);
    if (!isRecord(item.type, body)) continue;
    const properties = (await ctx.app.pageProperties(item.path)) ?? {};
    if (isAbout(item.path, properties)) continue;
    found.push(readExperiment(item.path, properties, body));
  }
  return found.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
}

/**
 * The experiment page type. Its fields are the schema, so they show in
 * Properties in a sensible order and are offered when a new one is made.
 * With Fly room off, a note of this type is an ordinary note.
 */
export function experimentType(): PageTypeSpec {
  return {
    type: FLY_EXPERIMENT,
    name: 'Fly experiment',
    fields: [
      { key: 'date', label: 'Date', kind: 'date' },
      { key: 'assay', label: 'Assay', kind: 'list' },
      { key: 'status', label: 'Status', kind: 'choice', options: [...STATUSES] },
      { key: 'lines', label: 'Fly lines', kind: 'links', linkType: 'flystock' },
      { key: 'cross', label: 'Cross', kind: 'link', linkType: 'flycross' },
      { key: 'genotype', label: 'Genotype', kind: 'text' },
      { key: 'inducer', label: 'Inducer', kind: 'text' },
      { key: 'dose', label: 'Dose', kind: 'text' },
      { key: 'vehicle', label: 'Vehicle', kind: 'text' },
      { key: 'induced', label: 'Readout after', kind: 'text' },
      { key: 'sex', label: 'Sex', kind: 'text' },
      { key: 'age', label: 'Age', kind: 'text' },
      { key: 'n', label: 'Flies', kind: 'text' },
      { key: 'plan', label: 'Plan', kind: 'link' },
      { key: 'project', label: 'Project', kind: 'link' },
      { key: 'data', label: 'Result files', kind: 'text' },
    ],
    create: ({ title }) => ({
      properties: { status: 'Planned' },
      body: starter(title),
    }),
  };
}

/**
 * What a new experiment note starts with: the headings already used in the
 * vault, and the groups table the check reads, with one row to copy.
 */
function starter(title: string): string {
  return [
    `# ${title}`,
    '',
    '## Aim',
    '',
    '## Groups',
    '',
    '| Genotype | Treatment | No of flies |',
    '| --- | --- | --- |',
    '|  |  |  |',
    '',
    '## Method',
    '',
    '## Results',
    '',
    '## Next steps',
    '',
  ].join('\n');
}

/** The check on the open note, as plain lines. Reads only, changes nothing. */
export async function checkOpen(
  ctx: ModuleContext,
  snap: Parameters<typeof worldOf>[1],
): Promise<string[]> {
  const path = ctx.app.openPage();
  if (path === null || !path.toLowerCase().endsWith('.md')) {
    return ['Open an experiment note first.'];
  }
  const properties = (await ctx.app.pageProperties(path)) ?? {};
  const body = bodyOf(await ctx.vault.readText(path).catch(() => ''));
  const experiment = readExperiment(path, properties, body);
  const world = await worldOf(ctx, snap);
  return reportLines(experiment, checkExperiment(experiment, world));
}

/**
 * Fills in the keys the open note already says, and gives back how many
 * went in. Only keys that were not set are touched, and nothing in the
 * note's text is changed.
 */
export async function fillOpen(
  ctx: ModuleContext,
  snap: Parameters<typeof worldOf>[1],
): Promise<number> {
  const path = ctx.app.openPage();
  if (path === null || !path.toLowerCase().endsWith('.md')) return 0;
  const properties = (await ctx.app.pageProperties(path)) ?? {};
  const body = bodyOf(await ctx.vault.readText(path).catch(() => ''));
  const experiment = readExperiment(path, properties, body);
  const offers = suggestions(experiment, await worldOf(ctx, snap), properties, body);
  if (offers.length === 0) return 0;
  const changes: Record<string, unknown> = {};
  for (const offer of offers) changes[offer.key] = offer.value;
  await ctx.app.setPageProperties(path, changes);
  return offers.length;
}

/** Every assay name the schema knows, for a message or a hint. */
export const assayList = ASSAYS.join(', ');

/**
 * What Morgan can look up about experiments: which ones used a line, what
 * dose was fed, and where the result files sit. It reads only.
 */
export function experimentTool(ctx: ModuleContext): AssistantToolSpec {
  return {
    id: 'flyroom.experiments',
    title: 'Find experiments',
    description:
      'Finds experiment notes by the words in their title, assay, genotype, fly lines, inducer, dose or tags. Use it for questions like "which experiments used daGS", "what dose of RU486 did I feed in March" or "where is the qPCR data". Returns each one with its date, assay, the lines it links to, the dose and where its result files are.',
    input: {
      query: { type: 'string', description: 'Words to match, or "" for the most recent.' },
      limit: { type: 'number', description: 'How many to return, up to 20. Default 8.' },
    },
    async run(input) {
      const query = typeof input['query'] === 'string' ? input['query'] : '';
      const asked = typeof input['limit'] === 'number' ? Math.floor(input['limit']) : 8;
      const limit = Math.min(Math.max(asked, 1), 20);
      const words = query
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w !== '');
      const all = await loadExperiments(ctx);
      const found = all
        .filter((e) => words.every((w) => searchText(e).includes(w)))
        .slice(0, limit);
      if (found.length === 0) return { text: 'No experiment note matches.' };
      return {
        text: found.map(describe).join('\n\n'),
        sources: found.map((e) => ({ path: e.path, title: e.title })),
      };
    },
  };
}

function searchText(e: Experiment): string {
  return [
    e.title,
    e.date,
    e.assays.join(' '),
    e.genotype,
    e.lines.join(' '),
    e.cross,
    e.inducer,
    e.dose?.text ?? '',
    e.project,
    e.plan,
    e.tags.join(' '),
    e.groups.map((g) => `${g.genotype} ${g.treatment}`).join(' '),
  ]
    .join(' ')
    .toLowerCase();
}

function describe(e: Experiment): string {
  const dose =
    e.dose === null
      ? ''
      : `${e.inducer || 'inducer not named'} at ${e.dose.text}${
          e.dose.perMl !== null && e.dose.unit !== 'µg/ml'
            ? ` (about ${String(e.dose.perMl)} µg/ml)`
            : ''
        }`;
  return [
    `${e.title}${e.date ? `, ${e.date}` : ''}`,
    [
      e.assays.length > 0 && `assay ${e.assays.join(' and ')}`,
      `status ${e.status}`,
      e.genotype && `genotype ${e.genotype}`,
      e.lines.length > 0 && `lines ${e.lines.join(' ')}`,
      e.cross && `from cross ${e.cross}`,
      dose,
      e.vehicle && `vehicle ${e.vehicle}`,
      e.inducedFor !== null && `readout ${String(e.inducedFor)} h after induction`,
      e.sex && `${e.sex} flies`,
      e.age !== null && `aged ${String(e.age)} d`,
      e.n !== null && `n ${String(e.n)}`,
      e.data && `results in ${e.data}`,
    ]
      .filter(Boolean)
      .join('; '),
    e.groups.length > 0 &&
      e.groups
        .map(
          (g) =>
            `- ${g.genotype || 'genotype not given'}${g.treatment ? ` on ${g.treatment}` : ''}${
              g.n === null ? '' : `, ${String(g.n)} flies`
            }${g.control ? ' (control)' : ''}`,
        )
        .join('\n'),
  ]
    .filter(Boolean)
    .join('\n');
}
