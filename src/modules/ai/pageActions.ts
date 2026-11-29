/**
 * Morgan's options on pages: a summary of the page, and a draft written
 * from the person's notes with citations from their reference library.
 * Both come back as suggestions; nothing changes until a choice is made.
 */
import type { AssistantActionSpec, AssistantSuggestion, ModuleContext } from '@core/api';
import { CONVERSATIONS_FOLDER, type SettingsStore } from './settings';
import { readable } from './tools';

/** The most of a page sent with a question. */
export const PAGE_LIMIT = 40_000;

const FRONTMATTER = /^﻿?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;

const titleOf = (path: string) => (path.split('/').pop() ?? path).replace(/\.md$/i, '');
const folderOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
const isPage = (path: string) =>
  path.toLowerCase().endsWith('.md') &&
  !path.toLowerCase().startsWith(`${CONVERSATIONS_FOLDER.toLowerCase()}/`);

/** A summary as a quote box headed **Summary**, with a clear edge so it can be replaced. */
export function summaryBox(summary: string): string {
  const lines = summary.trim().split('\n');
  return ['> **Summary**', '>', ...lines.map((l) => (l.trim() === '' ? '>' : `> ${l}`))].join('\n');
}

const OLD_BOX = /(^|\n)> \*\*Summary\*\*[ \t]*\n(?:>[^\n]*(?:\n|$))*/;

/**
 * The page with `summary` in a box near the top, after its properties and
 * title. A box from an earlier summary is replaced rather than added to.
 */
export function withSummary(text: string, summary: string): string {
  const front = FRONTMATTER.exec(text)?.[0] ?? '';
  let body = text.slice(front.length);
  const box = `${summaryBox(summary)}\n`;
  const existing = OLD_BOX.exec(body);
  if (existing) {
    const start = existing.index + (existing[1] ?? '').length;
    const rest = body.slice(existing.index + existing[0].length);
    return `${front}${body.slice(0, start)}${box}${rest}`;
  }
  const title = /^(\s*# [^\n]*\n)/.exec(body);
  const head = title?.[1] ?? '';
  body = body.slice(head.length).replace(/^\n*/, '');
  return `${front}${head}${head === '' ? '' : '\n'}${box}${body === '' ? '' : `\n${body}`}`;
}

/** The page's text for a question, if Morgan may read it. */
async function pageText(ctx: ModuleContext, store: SettingsStore, path: string): Promise<string> {
  const settings = await store.load();
  if (!readable(path, settings)) {
    throw new Error('This page is in a private folder, so Morgan cannot read it.');
  }
  const text = (await ctx.vault.readText(path)).replace(FRONTMATTER, '');
  return text.length > PAGE_LIMIT ? `${text.slice(0, PAGE_LIMIT)}\n\n(The page goes on.)` : text;
}

const stringOf = (value: unknown, key: string) => {
  const v =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : null;
  return typeof v === 'string' ? v.trim() : '';
};

/** "Summarise this page", with the summary added near its top or as a page of its own. */
export function summariseAction(ctx: ModuleContext, store: SettingsStore): AssistantActionSpec {
  return {
    id: 'ai.summarisePage',
    label: 'Summarise this page',
    where: 'page',
    shows: (target) => isPage(target.path),
    async ask(target) {
      const path = target.path;
      const text = await pageText(ctx, store, path);
      return {
        brief: `Summarise "${titleOf(path)}".`,
        question: `Summarise my page "${titleOf(path)}".`,
        guidance: [
          'Write a short summary of the page below: a sentence or two on what it is about, then the main points, decisions, results and open questions as "- " points. Use only what the page says, keep my terms, and keep it short enough to read at a glance.',
          '',
          `The page (${path}):`,
          '',
          text,
        ].join('\n'),
        answer: {
          describe: 'the summary',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string', description: 'The summary, as plain Markdown.' },
            },
            required: ['summary'],
            additionalProperties: false,
          },
          use(value): AssistantSuggestion {
            const summary = stringOf(value, 'summary');
            if (summary === '') throw new Error('The summary came back empty.');
            return {
              preview: summary,
              choices: [
                {
                  label: 'Add to the top of the page',
                  async run() {
                    await ctx.app.changePage(path, (page) => withSummary(page, summary));
                    return path;
                  },
                },
                {
                  label: 'Add as a new page',
                  async run() {
                    const link = await ctx.app.linkTarget(path);
                    return ctx.app.createPage(
                      folderOf(path),
                      `Summary of ${titleOf(path)}`,
                      undefined,
                      { body: `${summary}\n\nFrom [[${link}]].\n` },
                      { background: true },
                    );
                  },
                },
              ],
            };
          },
        },
      };
    },
  };
}

/** The citation keys in a draft, `[@key]` or `[@a; @b]`, each once. */
export function citedKeys(markdown: string): string[] {
  const keys = new Set<string>();
  for (const group of markdown.matchAll(/\[([^\]]*@[^\]]*)\]/g)) {
    for (const key of (group[1] ?? '').matchAll(/@([\w:.#$%&+?<>~/-]+)/g)) {
      const k = (key[1] ?? '').replace(/[.,;:]+$/, '');
      if (k !== '') keys.add(k);
    }
  }
  return [...keys];
}

/** Keys not in the library, checked with the References module's own tool where it is on. */
export async function unknownKeys(
  ctx: ModuleContext,
  keys: readonly string[],
): Promise<string[] | null> {
  const details = ctx.assistant.tools().find((t) => t.id === 'references.details');
  if (!details) return null;
  const missing: string[] = [];
  for (const key of keys) {
    const found = await details.run({ key }).catch(() => ({ text: 'No reference' }));
    if (found.text.startsWith('No reference')) missing.push(key);
  }
  return missing;
}

/** "Draft from my notes…": the person says what to draft, and Morgan writes it from their notes. */
export function draftAction(ctx: ModuleContext): AssistantActionSpec {
  return {
    id: 'ai.draft',
    label: 'Draft from my notes…',
    where: 'page',
    typeFirst: true,
    shows: (target) => isPage(target.path),
    ask(target) {
      const path = target.path;
      return {
        question: 'Draft ',
        guidance: [
          `The draft is for my page "${titleOf(path)}" (${path}); read it first to see where the draft goes.`,
          '',
          'Write the draft from my own notes: search and read them first, and use only what they say. Where something is missing, write [to check: what is needed] rather than filling it in.',
          'Cite works only from my reference library, found with the reference tools, as [@citekey] straight after the sentence they support, such as [@smith2019toll] or [@a; @b]. Never make up a key or a reference. If the reference tools are not there, write [citation needed] instead.',
          'Write as a scientist would in a thesis or paper: UK English, plain and precise, past tense for what was done, no em dashes, no headings unless the draft needs sections.',
        ].join('\n'),
        answer: {
          describe: 'the draft',
          schema: {
            type: 'object',
            properties: {
              draft: {
                type: 'string',
                description: 'The draft, as Markdown with [@key] citations.',
              },
            },
            required: ['draft'],
            additionalProperties: false,
          },
          async use(value): Promise<AssistantSuggestion> {
            const draft = stringOf(value, 'draft');
            if (draft === '') throw new Error('The draft came back empty.');
            const missing = await unknownKeys(ctx, citedKeys(draft));
            const check =
              missing === null
                ? citedKeys(draft).length > 0
                  ? [
                      'References is off, so the citations could not be checked against your library.',
                    ]
                  : []
                : missing.map((k) => `@${k} is not in your reference library`);
            return {
              preview: draft,
              check,
              choices: [
                {
                  label: 'Add to the end of this page',
                  async run() {
                    await ctx.app.appendToPage(path, `\n${draft}\n`);
                    return path;
                  },
                },
                {
                  label: 'Add as a new page',
                  async run() {
                    return ctx.app.createPage(
                      folderOf(path),
                      `Draft for ${titleOf(path)}`,
                      undefined,
                      { body: `${draft}\n` },
                      { background: true },
                    );
                  },
                },
              ],
            };
          },
        },
      };
    },
  };
}
