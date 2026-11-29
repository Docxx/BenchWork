/**
 * Handwriting to a lab note: the assistant is sent a picture of the ink,
 * with any text the device read from it, and suggests a tidy note in the
 * lab layout. The person adds it to that day's daily page or a new page.
 * The ink itself is never changed.
 */
import type {
  AssistantActionSpec,
  AssistantRequest,
  AssistantSuggestion,
  AssistantTarget,
  ModuleContext,
} from '@core/api';

export const LAB_NOTE_ACTION = 'handwriting.labNote';

/** The sections of a lab note, as on the Lab notebook's daily page. */
export const SECTIONS = [
  ['plan', 'Plan'],
  ['bench_notes', 'Bench notes'],
  ['experiments', 'Experiments'],
  ['tomorrow', 'Tomorrow'],
] as const;

export type SectionKey = (typeof SECTIONS)[number][0];

export interface LabNote {
  sections: Record<SectionKey, string>;
  unclear: string[];
}

const section = (what: string) => ({
  type: 'string',
  description: `Markdown for ${what}, or an empty string if the writing has none.`,
});

/** What the assistant answers with. */
export const LAB_NOTE_SCHEMA = {
  type: 'object',
  properties: {
    plan: section('the Plan: what was planned, as a "- [ ] " checklist where it reads as tasks'),
    bench_notes: section('the Bench notes: what was done and seen'),
    experiments: section('the Experiments: set-ups, conditions, samples and results'),
    tomorrow: section('Tomorrow: what to do next, as a "- [ ] " checklist'),
    unclear: {
      type: 'array',
      items: { type: 'string' },
      description:
        'Every word or number that could not be read with confidence, as written in the note.',
    },
  },
  required: ['plan', 'bench_notes', 'experiments', 'tomorrow', 'unclear'],
  additionalProperties: false,
};

/** The answer, if it has the shape asked for. */
export function parseLabNote(value: unknown): LabNote | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  const sections = {} as Record<SectionKey, string>;
  for (const [key] of SECTIONS) {
    const text = record[key];
    sections[key] = typeof text === 'string' ? text.trim() : '';
  }
  const unclear = Array.isArray(record['unclear'])
    ? record['unclear'].filter((w): w is string => typeof w === 'string' && w.trim() !== '')
    : [];
  if (SECTIONS.every(([key]) => sections[key] === '')) return null;
  return { sections, unclear };
}

/** The note as Markdown, one `## ` heading per section that has anything. */
export function noteMarkdown(note: LabNote, from: string | null): string {
  const parts: string[] = [];
  for (const [key, title] of SECTIONS) {
    const text = note.sections[key];
    if (text !== '') parts.push(`## ${title}\n\n${text}`);
  }
  if (from !== null) parts.push(from);
  return parts.join('\n\n');
}

/** `YYYY-MM-DD` for a moment, in local time. */
export function localDay(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const DATED = /(\d{4}-\d{2}-\d{2})/;

/**
 * The day the writing belongs to: a daily page's own day, else the day the
 * drawing was made (new drawings are named with it), else the file's time.
 * File times alone are not trusted first, as syncing changes them.
 */
export function writtenOn(drawing: string, page: string | null, modified: number | null): string {
  const pageName = page?.split('/').pop() ?? '';
  const pageDay = /^(\d{4}-\d{2}-\d{2})\.md$/i.exec(pageName)?.[1];
  if (pageDay !== undefined) return pageDay;
  const made = DATED.exec(drawing.split('/').pop() ?? '')?.[1];
  if (made !== undefined) return made;
  return localDay(modified ?? Date.now());
}

/** "3 November 2026" for `2026-11-03`. */
export function dayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function folderOf(path: string): string {
  const cut = path.lastIndexOf('/');
  return cut === -1 ? '' : path.slice(0, cut);
}

function stringList(value: unknown): string[] | null {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : null;
}

export function question(day: string, page: string | null, read: string | null): string {
  const lines = [
    `This is my handwriting from the bench, written on ${dayLabel(day)}${page !== null ? `, in the page "${page}"` : ''}. Turn it into a lab note.`,
    '',
    '- Put each part in the section it belongs to: Plan, Bench notes, Experiments or Tomorrow. Leave a section empty if nothing belongs there.',
    '- Keep my words, quantities, times and names exactly as written. Tidy spelling only where you are sure.',
    '- Use plain Markdown: short paragraphs, "- " lists, and a table where I wrote one. No headings: the sections give those.',
    '- Check stock, reagent, protocol and people names against my notes with the tools, and write each one found as a link, such as [[Drs-GFP]].',
    '- Where a word or number cannot be read, write [unclear: your best guess?] in the note and list it under unclear. Never fill gaps with anything I did not write.',
  ];
  if (read !== null && read.trim() !== '') {
    lines.push(
      '',
      `The device read the writing as follows. It can be wrong, so go by the picture:\n${read.trim()}`,
    );
  }
  return lines.join('\n');
}

/** What the person can do with the suggested note. */
export function suggestion(
  ctx: ModuleContext,
  note: LabNote,
  day: string,
  page: string | null,
): AssistantSuggestion {
  const from = async () =>
    page === null ? null : `Written by hand in [[${await ctx.app.linkTarget(page)}]].`;
  return {
    preview: noteMarkdown(note, null),
    check: note.unclear,
    choices: [
      {
        label: 'Add to lab note',
        async run() {
          const daily = await ctx.app.dayPage(day);
          if (daily === null) throw new Error('Open a vault first.');
          const link = await from();
          let linked = false;
          for (const [key, title] of SECTIONS) {
            let text = note.sections[key];
            if (text === '') continue;
            if (!linked && link !== null) {
              text = `${text}\n\n${link}`;
              linked = true;
            }
            await ctx.app.appendToPage(daily, text, { under: title });
          }
          return daily;
        },
      },
      {
        label: 'Add as a new page',
        async run() {
          const body = noteMarkdown(note, await from());
          const path = await ctx.app.createPage(
            page === null ? '' : folderOf(page),
            `Lab note ${day}`,
            undefined,
            { body },
            { background: true },
          );
          if (path === null) throw new Error('The page could not be made.');
          return path;
        },
      },
    ],
  };
}

/** "Make a lab note" on drawings, and on strokes chosen with the lasso. */
export function labNoteAction(
  ctx: ModuleContext,
): Omit<AssistantActionSpec, 'ask'> & { ask(target: AssistantTarget): Promise<AssistantRequest> } {
  return {
    id: LAB_NOTE_ACTION,
    label: 'Make a lab note',
    where: 'ink',
    shows: (target) => target.path.toLowerCase().endsWith('.ink.json'),
    async ask(target: AssistantTarget) {
      const ink = await ctx.ink.read(target.path);
      if (ink === null) throw new Error('This drawing could not be read.');
      const chosen = stringList(target.data?.['strokes']);
      const strokes = ink.strokes.filter(
        (s) => s.tool === 'pen' && (chosen === null || chosen.includes(s.id)),
      );
      const picture = strokes.length > 0 ? ctx.ink.picture(strokes) : null;
      if (picture === null) throw new Error('There is no writing here yet.');
      const pageValue = target.data?.['page'];
      const page = typeof pageValue === 'string' ? pageValue : ctx.app.openPage();
      const info = await ctx.vault.fileInfo(target.path).catch(() => null);
      const day = writtenOn(target.path, page, info?.modified ?? null);
      return {
        question: question(day, page, chosen === null ? ink.recognisedText : null),
        brief: `Turn the handwriting from ${dayLabel(day)} into a lab note.`,
        attach: [
          {
            kind: 'image',
            title: `Handwriting, ${dayLabel(day)}`,
            path: target.path,
            mediaType: picture.mediaType,
            data: picture.data,
          },
        ],
        answer: {
          describe: 'the lab note',
          schema: LAB_NOTE_SCHEMA,
          use: (value) => {
            const note = parseLabNote(value);
            if (note === null) throw new Error('The lab note came back empty.');
            return suggestion(ctx, note, day, page);
          },
        },
      };
    },
  };
}
