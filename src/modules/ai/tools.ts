/**
 * What the model can do in the vault: search it, read a page or record, see
 * what links to a page, and list what changed. Tools only read. Private
 * folders are left out of every one, and other modules' tools join through
 * `ctx.assistant`.
 */
import type { BetaTool } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { AssistantToolSpec, ModuleContext } from '@core/api';
import { CONVERSATIONS_FOLDER, isPrivate, type AiSettings } from './settings';
import type { SourceBook } from './sources';

export interface AssistantTool {
  definition: BetaTool;
  /** A few words for the panel while the tool runs, such as `Searching for "Toll"`. */
  describe(input: Record<string, unknown>): string;
  run(input: Record<string, unknown>): Promise<string>;
}

/** Most of a file the model reads in one go. Longer files are read in parts. */
export const READ_LIMIT = 12_000;
const TEXT_FILES = /\.(md|ya?ml|txt|csv|tsv|json)$/i;

function text(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  return typeof value === 'string' ? value.trim() : '';
}

function number(input: Record<string, unknown>, key: string, fallback: number): number {
  const value = input[key];
  return typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : fallback;
}

function baseName(path: string): string {
  const name = path.split('/').pop() ?? path;
  return name.replace(/\.(md|[a-z]+\.ya?ml|ya?ml|txt|csv|tsv|json)$/i, '');
}

/** Whether the assistant may look at `path` at all. */
export function readable(path: string, settings: AiSettings): boolean {
  if (path === '' || path.startsWith('/') || /(^|\/)\.\.?(\/|$)/.test(path)) return false;
  if (path.split('/').some((part) => part.startsWith('.'))) return false;
  return !isPrivate(path, settings);
}

/** Searched, but not its own past conversations, which would only echo itself. */
function searchable(path: string, settings: AiSettings): boolean {
  return (
    readable(path, settings) &&
    !path.toLowerCase().startsWith(`${CONVERSATIONS_FOLDER.toLowerCase()}/`)
  );
}

/** The API's name for a module's tool: letters, digits, `_` and `-` only. */
export function toolName(id: string): string {
  return `module_${id.replace(/\./g, '__')}`.slice(0, 64);
}

export function buildTools(
  ctx: ModuleContext,
  settings: AiSettings,
  book: SourceBook,
): Map<string, AssistantTool> {
  const tools = new Map<string, AssistantTool>();

  tools.set('search', {
    definition: {
      name: 'search',
      description:
        "Full-text search of the person's notes, pages and records (such as fly stocks, protocols and datasets). Matches words, not meaning, so try a few phrasings and synonyms. Returns labelled snippets; read a result to see all of it.",
      input_schema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Words to search for.' },
          limit: { type: 'number', description: 'How many results, 1 to 25. Default 10.' },
        },
        required: ['query'],
      },
    },
    describe: (input) => `Searching for "${text(input, 'query')}"`,
    async run(input) {
      const query = text(input, 'query');
      if (query === '') return 'Give some words to search for.';
      const limit = Math.max(1, Math.min(number(input, 'limit', 10), 25));
      const hits = (await ctx.search.query(query, limit * 2))
        .filter((hit) => searchable(hit.path, settings))
        .slice(0, limit);
      if (hits.length === 0) return `Nothing in the vault matches "${query}".`;
      return hits
        .map((hit) => {
          const source = book.add({ path: hit.path, title: hit.title });
          return `[${source.id}] ${hit.title} (${hit.path})\n${hit.snippet}`;
        })
        .join('\n\n');
    },
  });

  tools.set('read', {
    definition: {
      name: 'read',
      description: `Reads a page or record in full, by its path from search or list_items. Long files come in parts of ${String(READ_LIMIT)} characters; pass offset to read further.`,
      input_schema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'The vault path, such as Lab Notes/Run 3.md.' },
          offset: { type: 'number', description: 'Character to start from. Default 0.' },
        },
        required: ['path'],
      },
    },
    describe: (input) => `Reading ${baseName(text(input, 'path'))}`,
    async run(input) {
      const path = text(input, 'path');
      if (!readable(path, settings))
        return `${path} cannot be read: it is private or not a vault file.`;
      if (/\.pdf$/i.test(path)) return 'PDFs cannot be read by Morgan yet.';
      if (!TEXT_FILES.test(path)) return `${path} is not a page or record Morgan can read.`;
      if (!(await ctx.vault.exists(path))) return `There is no file at ${path}.`;
      const all = await ctx.vault.readText(path);
      const offset = Math.max(0, number(input, 'offset', 0));
      const part = all.slice(offset, offset + READ_LIMIT);
      const source = book.add({ path, title: baseName(path) });
      const more =
        offset + READ_LIMIT < all.length
          ? `\n\n[${String(all.length - offset - READ_LIMIT)} more characters; read again with offset ${String(offset + READ_LIMIT)}]`
          : '';
      return `[${source.id}] ${source.title} (${path})\n${part}${more}`;
    },
  });

  tools.set('links_to', {
    definition: {
      name: 'links_to',
      description:
        'Lists the pages and records that link to a page, to follow a subject through the vault.',
      input_schema: {
        type: 'object',
        properties: { path: { type: 'string', description: 'The page linked to.' } },
        required: ['path'],
      },
    },
    describe: (input) => `Finding what links to ${baseName(text(input, 'path'))}`,
    async run(input) {
      const path = text(input, 'path');
      if (!readable(path, settings))
        return `${path} cannot be read: it is private or not a vault file.`;
      const items = (await ctx.app.linksTo(path)).filter((item) => searchable(item.path, settings));
      book.mention(path);
      for (const item of items) book.mention(item.path);
      if (items.length === 0) return `Nothing links to ${path}.`;
      return items.map((item) => `${item.title} (${item.type || 'page'}): ${item.path}`).join('\n');
    },
  });

  tools.set('list_items', {
    definition: {
      name: 'list_items',
      description:
        "Lists pages and records, most recently changed first: useful for 'what have I done since…' and for finding records of a type, such as flystock, dataset or protocol. Returns paths to read.",
      input_schema: {
        type: 'object',
        properties: {
          type: { type: 'string', description: 'Only this page type or record kind.' },
          changed_since: {
            type: 'string',
            description: 'Only items changed on or after this day, YYYY-MM-DD.',
          },
          limit: { type: 'number', description: 'How many, 1 to 100. Default 30.' },
        },
      },
    },
    describe: (input) => {
      const type = text(input, 'type');
      return type === '' ? 'Listing recent pages' : `Listing ${type} records`;
    },
    async run(input) {
      const type = text(input, 'type').toLowerCase();
      const since = text(input, 'changed_since');
      const from = /^\d{4}-\d{2}-\d{2}$/.test(since)
        ? new Date(`${since}T00:00:00`).getTime()
        : null;
      const limit = Math.max(1, Math.min(number(input, 'limit', 30), 100));
      const items = (await ctx.app.items())
        .filter((item) => searchable(item.path, settings))
        .filter((item) => type === '' || item.type.toLowerCase() === type)
        .filter((item) => from === null || (item.changed ?? 0) >= from)
        .sort((a, b) => (b.changed ?? 0) - (a.changed ?? 0))
        .slice(0, limit);
      if (items.length === 0) return 'No pages or records match.';
      for (const item of items) book.mention(item.path);
      return items
        .map((item) => {
          const day =
            item.changed === null
              ? ''
              : `, changed ${new Date(item.changed).toISOString().slice(0, 10)}`;
          return `${item.title} (${item.type || 'page'}${day}): ${item.path}`;
        })
        .join('\n');
    },
  });

  for (const spec of ctx.assistant.tools())
    tools.set(toolName(spec.id), moduleTool(spec, settings, book));
  return tools;
}

function moduleTool(
  spec: AssistantToolSpec,
  settings: AiSettings,
  book: SourceBook,
): AssistantTool {
  return {
    definition: {
      name: toolName(spec.id),
      description: spec.description,
      input_schema: { type: 'object', properties: spec.input, required: spec.required ?? [] },
    },
    describe: () => spec.title,
    async run(input) {
      const result = await spec.run(input);
      // A tool should leave private files out itself; if any slipped through, send none of it.
      if ((result.sources ?? []).some((s) => !readable(s.path, settings))) {
        return 'Part of what this tool found is in a private folder, so none of it was sent. Ask about something else, or more narrowly.';
      }
      const sources = result.sources ?? [];
      if (sources.length === 0) book.rememberScope(settings);
      const labels = sources.map((s) => {
        const source = book.add(s);
        return `[${source.id}] ${source.title} (${source.path})`;
      });
      return labels.length > 0 ? `${result.text}\n\nSources:\n${labels.join('\n')}` : result.text;
    },
  };
}
