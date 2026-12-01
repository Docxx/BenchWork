/**
 * Tools that change the vault, for when the person asks Morgan to do
 * something: edit, add to or create pages, make sections, rename, move or
 * recycle pages, and set a record's fields. Each change goes through the core
 * API, so an open page shows it at once, and each is recorded with a way to
 * undo it. Private folders and BenchWork's own files are never touched.
 */
import type { ModuleContext } from '@core/api';
import type { AssistantTool } from './tools';
import { readable } from './tools';
import type { AiSettings } from './settings';

/** Records a change the person can see, with a way to undo it if there is one. */
export type RecordChange = (
  summary: string,
  path: string | null,
  undo: (() => Promise<void>) | null,
) => void;

/** The names of the tools that change files, so they run one at a time. */
export const CHANGE_TOOLS = new Set([
  'edit_page',
  'append_to_page',
  'create_page',
  'create_section',
  'rename_item',
  'move_item',
  'recycle_item',
  'set_record_fields',
]);

const PAGE = /\.md$/i;
const RECORD = /\.[a-z-]+\.ya?ml$/i;

function text(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  return typeof value === 'string' ? value : '';
}

function name(path: string): string {
  return (path.split('/').pop() ?? path).replace(/\.md$/i, '');
}

function folderOf(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i);
}

/** The same text, give or take how the editor lays out spaces and blank lines. */
export function sameText(a: string, b: string): boolean {
  const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
  return tidy(a) === tidy(b);
}

/** Replaces `find` once in `page`, which must hold it exactly once. */
export function replaceOnce(page: string, find: string, replace: string): string {
  if (find === '') throw new Error('Give the exact text to replace.');
  const first = page.indexOf(find);
  if (first < 0)
    throw new Error('That text is not on the page. Read the page again and copy it exactly.');
  if (page.indexOf(find, first + find.length) >= 0)
    throw new Error('That text is on the page more than once. Include more of it.');
  return page.slice(0, first) + replace + page.slice(first + find.length);
}

export function buildChangeTools(
  ctx: ModuleContext,
  settings: AiSettings,
  record: RecordChange,
): Map<string, AssistantTool> {
  const tools = new Map<string, AssistantTool>();

  const allowed = (path: string, what: string) => {
    if (!readable(path, settings)) throw new Error(`${what} is private or not a vault file.`);
  };
  async function page(path: string): Promise<string> {
    allowed(path, path);
    if (!PAGE.test(path)) throw new Error(`${path} is not a page.`);
    if (!(await ctx.vault.exists(path))) throw new Error(`There is no page at ${path}.`);
    return ctx.vault.readText(path);
  }
  /** Changes a page, keeping a copy first, and records how to put it back. */
  async function change(path: string, summary: string, edit: (text: string) => string) {
    const before = await page(path);
    await ctx.vault.keepSnapshot(path);
    let after = before;
    await ctx.app.changePage(path, (current) => {
      after = edit(current);
      return after;
    });
    record(summary, path, () =>
      ctx.app.changePage(path, (current) => {
        if (!sameText(current, after))
          throw new Error('The page has changed since. Open its history to go back.');
        return before;
      }),
    );
  }

  tools.set('edit_page', {
    definition: {
      name: 'edit_page',
      description:
        'Changes part of a page: replaces old_text, copied exactly from the page as read, with new_text. Use for corrections, rewording and ticking tasks. Read the page first. To change several places, call it once for each.',
      input_schema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'The page, such as Lab Notes/Run 3.md.' },
          old_text: { type: 'string', description: 'Text on the page now, exactly, found once.' },
          new_text: { type: 'string', description: 'What it becomes, as Markdown.' },
        },
        required: ['path', 'old_text', 'new_text'],
      },
    },
    describe: (input) => `Editing ${name(text(input, 'path'))}`,
    async run(input) {
      const path = text(input, 'path').trim();
      await change(path, `Edited ${name(path)}`, (current) =>
        replaceOnce(current, text(input, 'old_text'), text(input, 'new_text')),
      );
      return `Changed ${path}.`;
    },
  });

  tools.set('append_to_page', {
    definition: {
      name: 'append_to_page',
      description:
        'Adds Markdown to the end of a page, or to the end of the section under a "## " heading (made if missing). Use for new tasks such as "- [ ] Order fly food", notes and lists.',
      input_schema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'The page.' },
          markdown: { type: 'string', description: 'What to add.' },
          under: { type: 'string', description: 'A "## " heading to add it under, if any.' },
        },
        required: ['path', 'markdown'],
      },
    },
    describe: (input) => `Adding to ${name(text(input, 'path'))}`,
    async run(input) {
      const path = text(input, 'path').trim();
      const before = await page(path);
      await ctx.vault.keepSnapshot(path);
      const under = text(input, 'under').trim();
      await ctx.app.appendToPage(path, text(input, 'markdown'), under ? { under } : undefined);
      const after = await ctx.vault.readText(path);
      record(`Added to ${name(path)}`, path, () =>
        ctx.app.changePage(path, (current) => {
          if (!sameText(current, after))
            throw new Error('The page has changed since. Open its history to go back.');
          return before;
        }),
      );
      return `Added to ${path}.`;
    },
  });

  tools.set('create_page', {
    definition: {
      name: 'create_page',
      description:
        'Creates a page in a section, with Markdown content, without opening it. Folders are notebooks and sections, such as "Lab Notes" or "PhD/Chapter 2". Returns the new page\'s path.',
      input_schema: {
        type: 'object',
        properties: {
          folder: { type: 'string', description: 'The section or notebook to put it in.' },
          title: { type: 'string', description: 'The page title, which becomes its name.' },
          markdown: { type: 'string', description: 'The page content, without the title.' },
        },
        required: ['folder', 'title', 'markdown'],
      },
    },
    describe: (input) => `Creating ${text(input, 'title')}`,
    async run(input) {
      const folder = text(input, 'folder')
        .trim()
        .replace(/^\/+|\/+$/g, '');
      allowed(folder || text(input, 'title'), folder || 'That folder');
      const created = await ctx.app.createPage(
        folder,
        text(input, 'title').trim(),
        undefined,
        { body: text(input, 'markdown') },
        { background: true },
      );
      if (created === null) throw new Error('The page could not be created there.');
      record(`Created ${name(created)}`, created, async () => {
        await ctx.app.askToRecycle({ path: created, name: name(created) });
      });
      return `Created ${created}.`;
    },
  });

  tools.set('create_section', {
    definition: {
      name: 'create_section',
      description:
        'Creates a section inside a notebook or section, or a new notebook when folder is empty. Returns its path.',
      input_schema: {
        type: 'object',
        properties: {
          folder: { type: 'string', description: 'Where to make it; empty for a new notebook.' },
          title: { type: 'string', description: 'Its name.' },
        },
        required: ['folder', 'title'],
      },
    },
    describe: (input) => `Creating ${text(input, 'title')}`,
    async run(input) {
      const folder = text(input, 'folder')
        .trim()
        .replace(/^\/+|\/+$/g, '');
      const title = text(input, 'title').trim();
      allowed(folder ? `${folder}/${title}` : title, title);
      const created = await ctx.app.createFolder(folder, title);
      if (created === null) throw new Error('The section could not be created there.');
      record(`Created ${name(created)}`, null, async () => {
        await ctx.app.askToRecycle({ path: created, name: name(created) });
      });
      return `Created ${created}.`;
    },
  });

  tools.set('rename_item', {
    definition: {
      name: 'rename_item',
      description: 'Renames a page, section or notebook. Links to it keep working.',
      input_schema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'What to rename.' },
          title: { type: 'string', description: 'Its new name.' },
        },
        required: ['path', 'title'],
      },
    },
    describe: (input) => `Renaming ${name(text(input, 'path'))}`,
    async run(input) {
      const path = text(input, 'path').trim();
      allowed(path, path);
      const old = name(path);
      const renamed = await ctx.app.renameItem(path, text(input, 'title').trim());
      if (renamed === null) throw new Error(`${path} could not be renamed.`);
      record(`Renamed ${old} to ${name(renamed)}`, renamed, async () => {
        if ((await ctx.app.renameItem(renamed, old)) === null)
          throw new Error('It could not be renamed back.');
      });
      return `Renamed to ${renamed}.`;
    },
  });

  tools.set('move_item', {
    definition: {
      name: 'move_item',
      description: 'Moves a page or section into another notebook or section. Links keep working.',
      input_schema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'What to move.' },
          folder: { type: 'string', description: 'The notebook or section to move it into.' },
        },
        required: ['path', 'folder'],
      },
    },
    describe: (input) => `Moving ${name(text(input, 'path'))}`,
    async run(input) {
      const path = text(input, 'path').trim();
      const folder = text(input, 'folder')
        .trim()
        .replace(/^\/+|\/+$/g, '');
      allowed(path, path);
      allowed(folder || name(path), folder);
      const from = folderOf(path);
      const moved = await ctx.app.moveItem(path, folder);
      if (moved === null) throw new Error(`${path} could not be moved.`);
      record(`Moved ${name(path)} to ${folder || 'the top level'}`, moved, async () => {
        if ((await ctx.app.moveItem(moved, from)) === null)
          throw new Error('It could not be moved back.');
      });
      return `Moved to ${moved}.`;
    },
  });

  tools.set('recycle_item', {
    definition: {
      name: 'recycle_item',
      description:
        'Puts a page or section in the Recycle Bin, after the person confirms in BenchWork. Nothing is deleted for good. Only when the person asked for it to go.',
      input_schema: {
        type: 'object',
        properties: { path: { type: 'string', description: 'What to recycle.' } },
        required: ['path'],
      },
    },
    describe: (input) => `Recycling ${name(text(input, 'path'))}`,
    async run(input) {
      const path = text(input, 'path').trim();
      allowed(path, path);
      if (!(await ctx.app.askToRecycle({ path, name: name(path) })))
        return 'The person chose to keep it.';
      record(`Moved ${name(path)} to the Recycle Bin`, null, null);
      return `${path} is in the Recycle Bin.`;
    },
  });

  tools.set('set_record_fields', {
    definition: {
      name: 'set_record_fields',
      description:
        'Sets fields of a record, such as a meeting, fly stock or sample (a .yaml file), keeping the rest. A field set to null is removed. Read the record first.',
      input_schema: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'The record, such as Meetings/Lab meeting.meeting.yaml.',
          },
          fields: { type: 'object', description: 'Field names and their new values.' },
        },
        required: ['path', 'fields'],
      },
    },
    describe: (input) => `Updating ${name(text(input, 'path'))}`,
    async run(input) {
      const path = text(input, 'path').trim();
      allowed(path, path);
      if (!RECORD.test(path)) throw new Error(`${path} is not a record.`);
      const fields = input['fields'];
      if (fields === null || typeof fields !== 'object' || Array.isArray(fields))
        throw new Error('Give the fields as an object.');
      const current = await ctx.vault.readRecord(path);
      if (current.error !== null) throw new Error(current.error);
      await ctx.vault.keepSnapshot(path);
      const changes = fields as Record<string, unknown>;
      const previous: Record<string, unknown> = {};
      for (const key of Object.keys(changes)) previous[key] = current.data[key] ?? null;
      await ctx.vault.updateRecord(path, changes);
      record(`Updated ${name(path).replace(RECORD, '')}`, path, () =>
        ctx.vault.updateRecord(path, previous),
      );
      return `Updated ${path}.`;
    },
  });

  return tools;
}
