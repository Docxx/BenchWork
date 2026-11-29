/**
 * Morgan and meetings: tools to look meetings up, "Prepare for this
 * meeting" (a draft agenda from what changed since the last one) and "Pull
 * out the actions" (tasks with who and when, from a meeting's notes or any
 * page). Both come back as suggestions; nothing is written until chosen.
 */
import type {
  AssistantActionSpec,
  AssistantSuggestion,
  AssistantToolSpec,
  ModuleContext,
} from '@core/api';
import {
  label,
  loadEntries,
  readEntry,
  saveEntry,
  text,
  today,
  validDay,
  type Entry,
} from '../research/api';
import { actionLines, followUpLine, writeFollowUps, type FollowUp } from './meetings';

const isMeeting = (path: string) => path.toLowerCase().endsWith('.meeting.yaml');
const pageName = (path: string) =>
  (path.split('/').pop() ?? path).replace(/\.(?:md|meeting\.yaml)$/i, '');

/** The people at a meeting, as lower-case names. */
export function peopleOf(meeting: Entry): string[] {
  return text(meeting.data['participants'])
    .split(/[,;\n]|\band\b/i)
    .map((p) => p.trim().replace(/^@/, '').toLowerCase())
    .filter(Boolean);
}

/** A meeting as text: a line about it, then, in full, each part that has words. */
export function describeMeeting(meeting: Entry, full: boolean): string {
  const date = text(meeting.data['date']);
  const head = `${meeting.title}: ${date || 'no date'}${text(meeting.data['participants']) ? ` with ${text(meeting.data['participants'])}` : ''}, ${text(meeting.data['status']) || 'no status'}`;
  if (!full) return head;
  const linked = [label(meeting.data['experiments']), label(meeting.data['questions'])]
    .filter(Boolean)
    .join(', ');
  return [
    head,
    linked && `Linked: ${linked}`,
    ...(
      [
        ['Agenda', 'agenda'],
        ['Notes', 'notes'],
        ['Decisions', 'decisions'],
        ['Follow-ups', 'actions'],
      ] as const
    ).map(([name, key]) =>
      text(meeting.data[key]).trim() ? `${name}:\n${text(meeting.data[key]).trim()}` : '',
    ),
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Meetings, newest first. */
async function meetings(ctx: ModuleContext): Promise<Entry[]> {
  // None from private folders, so they never reach a tool's answer or a question.
  return (await loadEntries(ctx))
    .filter((e) => (e.type === 'meeting' || isMeeting(e.path)) && ctx.assistant.readable(e.path))
    .sort((a, b) => text(b.data['date']).localeCompare(text(a.data['date'])));
}

/**
 * The meeting before this one: the latest earlier one sharing someone, or
 * failing that the latest earlier one. Null when there is none.
 */
export function previousMeeting(all: readonly Entry[], meeting: Entry): Entry | null {
  const date = text(meeting.data['date']);
  const earlier = all
    .filter((m) => m.path !== meeting.path)
    .filter(
      (m) => validDay(text(m.data['date'])) && (!validDay(date) || text(m.data['date']) < date),
    )
    .sort((a, b) => text(b.data['date']).localeCompare(text(a.data['date'])));
  const people = new Set(peopleOf(meeting));
  return earlier.find((m) => peopleOf(m).some((p) => people.has(p))) ?? earlier[0] ?? null;
}

export function meetingTools(ctx: ModuleContext): AssistantToolSpec[] {
  return [
    {
      id: 'meeting-organiser.meetings',
      title: 'Meetings',
      description:
        'Lists meeting notes, newest first, with date, who was there and status. Filter by a person or by words in the title.',
      input: {
        query: { type: 'string', description: 'Words in the title, or "".' },
        person: { type: 'string', description: 'Someone who was there, or "".' },
        limit: { type: 'number', description: 'Most meetings to give, 1 to 30. Default 10.' },
      },
      async run(input) {
        const words = text(input['query']).toLowerCase().split(/\s+/).filter(Boolean);
        const person = text(input['person']).trim().replace(/^@/, '').toLowerCase();
        const raw = input['limit'];
        const limit = Math.max(1, Math.min(typeof raw === 'number' ? Math.floor(raw) : 10, 30));
        const found = (await meetings(ctx))
          .filter((m) => words.every((w) => m.title.toLowerCase().includes(w)))
          .filter((m) => person === '' || peopleOf(m).some((p) => p.includes(person)))
          .slice(0, limit);
        if (found.length === 0) return { text: 'No meeting matches.' };
        return {
          text: found.map((m) => `- ${describeMeeting(m, false)} (${m.path})`).join('\n'),
          sources: found.map((m) => ({ path: m.path, title: m.title })),
        };
      },
    },
    {
      id: 'meeting-organiser.meeting',
      title: 'A meeting in full',
      description:
        'Gives one meeting in full: agenda, notes, decisions and follow-ups. Name it, or give its path from the list of meetings.',
      input: { meeting: { type: 'string', description: "The meeting's title or path." } },
      required: ['meeting'],
      async run(input) {
        const wanted = text(input['meeting']).trim().toLowerCase();
        const all = await meetings(ctx);
        const found =
          all.find((m) => m.path.toLowerCase() === wanted) ??
          all.find((m) => m.title.toLowerCase() === wanted) ??
          all.find((m) => m.title.toLowerCase().includes(wanted));
        if (!found) return { text: `No meeting is called ${wanted}.` };
        return {
          text: describeMeeting(found, true),
          sources: [{ path: found.path, title: found.title }],
        };
      },
    },
  ];
}

/** The meeting as it is on disk now, to change it. */
async function fresh(ctx: ModuleContext, meeting: Entry): Promise<Entry> {
  return readEntry(ctx, meeting);
}

/** What is offered for a draft agenda: adding it to the meeting's agenda. */
export function agendaSuggestion(
  ctx: ModuleContext,
  meeting: Entry,
  agenda: string,
): AssistantSuggestion {
  return {
    preview: agenda,
    choices: [
      {
        label: 'Add to the agenda',
        async run() {
          const now = await fresh(ctx, meeting);
          const old = text(now.data['agenda']).trim();
          await saveEntry(ctx, now, { agenda: old ? `${old}\n\n${agenda}` : agenda });
          return now.path;
        },
      },
    ],
  };
}

/** "Prepare for this meeting" on a meeting. */
export function prepareAction(ctx: ModuleContext): AssistantActionSpec {
  return {
    id: 'meeting-organiser.prepare',
    label: 'Prepare for this meeting',
    where: 'meeting',
    shows: (target) => isMeeting(target.path),
    async ask(target) {
      const all = await meetings(ctx);
      const meeting = all.find((m) => m.path === target.path);
      if (!meeting) throw new Error('This meeting could not be read.');
      const last = previousMeeting(all, meeting);
      const since = last ? text(last.data['date']) : null;
      return {
        brief: `Prepare for "${meeting.title}".`,
        question: `Prepare a draft agenda for my meeting "${meeting.title}".`,
        guidance: [
          `Today is ${today()}. Gather what has changed ${since ? `since the last meeting on ${since}` : 'over the last four weeks'} and turn it into a draft agenda. Use the tools: protocol runs started or finished, results and notes written, papers added or read, tasks done and tasks overdue, and whether the follow-ups from the last meeting were done. Search my notes for anything else since then.`,
          'Write the agenda as short plain lines: one "- " line per item in a sensible order (follow-ups from last time first, then results, then problems and decisions needed, then plans), with a few words of detail and [[note name]] links under each as indented "- " lines. End with "- Questions to ask" and the questions under it. No headings, no bold. Leave out anything already on the agenda below. Say [to check: ...] where you are unsure. UK English, no em dashes.',
          '',
          'This meeting:',
          describeMeeting(meeting, true),
          '',
          last
            ? `The last meeting:\n${describeMeeting(last, true)}`
            : 'There is no earlier meeting note.',
        ].join('\n'),
        answer: {
          describe: 'the draft agenda',
          schema: {
            type: 'object',
            properties: {
              agenda: { type: 'string', description: 'The draft agenda, as plain lines.' },
            },
            required: ['agenda'],
            additionalProperties: false,
          },
          use(value) {
            const raw =
              typeof value === 'object' && value !== null
                ? (value as Record<string, unknown>)['agenda']
                : null;
            const agenda = text(raw).trim();
            if (agenda === '') throw new Error('The agenda came back empty.');
            return agendaSuggestion(ctx, meeting, agenda);
          },
        },
      };
    },
  };
}

/** What the assistant answers with for actions. */
export const ACTIONS_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      description: 'The actions agreed, in the order they come, at most 20.',
      items: {
        type: 'object',
        properties: {
          task: {
            type: 'string',
            description: 'What to do, as a short task starting with a verb.',
          },
          person: { type: 'string', description: 'Who does it, as one name, or "" if not said.' },
          due: { type: 'string', description: 'When by, as YYYY-MM-DD, or "" if not said.' },
        },
        required: ['task', 'person', 'due'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
};

export function parseActions(value: unknown): FollowUp[] {
  const raw =
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)['items']
      : null;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.flatMap((r: unknown) => {
    if (typeof r !== 'object' || r === null) return [];
    const row = r as Record<string, unknown>;
    const task = text(row['task']).replace(/\s+/g, ' ').trim();
    if (task === '' || seen.has(task.toLowerCase())) return [];
    seen.add(task.toLowerCase());
    const person = text(row['person']).trim().replace(/^@/, '');
    const due = text(row['due']).trim();
    return [{ task, person: person || null, due: validDay(due) ? due : null }];
  });
}

const shown = (a: FollowUp) =>
  `${a.task}${a.person ? ` (@${a.person})` : ''}${a.due ? `, by ${a.due}` : ''}`;

/**
 * What is offered for actions: tick which to keep, then add them as tasks.
 * From a meeting they go to its follow-ups and its tasks page; from a page,
 * under its "Actions" heading.
 */
export function actionsSuggestion(
  ctx: ModuleContext,
  from: { meeting: Entry } | { page: string },
  found: readonly FollowUp[],
): AssistantSuggestion {
  if (found.length === 0) return { preview: 'No actions were agreed in these notes.', choices: [] };
  const picked = (chosen: number[]) =>
    chosen.map((i) => found[i]).filter((a): a is FollowUp => a !== undefined);
  return {
    preview: found.map((a) => `- ${shown(a)}`).join('\n'),
    pick: { label: 'Add these as tasks', items: found.map(shown) },
    choices: [
      'meeting' in from
        ? {
            label: 'Add as follow-up tasks',
            async run(chosen) {
              const items = picked(chosen);
              if (items.length === 0) return null;
              const { path } = await writeFollowUps(ctx, await fresh(ctx, from.meeting), items);
              // Keep the meeting's own list of follow-ups complete too.
              const now = await fresh(ctx, from.meeting);
              const old = actionLines(now.data['actions']);
              const known = new Set(old.map((a) => a.toLowerCase()));
              const added = items.map((a) => a.task).filter((t) => !known.has(t.toLowerCase()));
              if (added.length > 0)
                await saveEntry(ctx, now, { actions: [...old, ...added].join('\n') });
              return path;
            },
          }
        : {
            label: 'Add as tasks on this page',
            async run(chosen) {
              const items = picked(chosen);
              if (items.length === 0) return null;
              const body = await ctx.vault.readText(from.page);
              const lines = items
                .filter((a) => !body.includes(`] ${a.task}`))
                .map((a) => followUpLine(a, null));
              if (lines.length > 0)
                await ctx.app.appendToPage(from.page, lines.join('\n'), { under: 'Actions' });
              return from.page;
            },
          },
    ],
  };
}

const ACTIONS_GUIDANCE = (when: string) =>
  [
    `Find the actions agreed in these meeting notes: things someone will do, with who does it and when by if the notes say. The meeting was on ${when}; turn days such as "next Friday" into dates from it.`,
    'Each task is short and starts with a verb, such as "Order more balancer stocks". Leave out things already done, decisions that need no action, and anything only discussed. Give "" for who or when if the notes do not say; never guess them. UK English, no em dashes.',
  ].join('\n');

/** "Pull out the actions" on a meeting, or on any page of notes. */
export function actionsAction(ctx: ModuleContext, where: 'meeting' | 'page'): AssistantActionSpec {
  return {
    id: where === 'meeting' ? 'meeting-organiser.actions' : 'meeting-organiser.pageActions',
    label: 'Pull out the actions',
    where,
    shows: (target) =>
      where === 'meeting' ? isMeeting(target.path) : target.path.toLowerCase().endsWith('.md'),
    async ask(target) {
      if (where === 'page') {
        const name = pageName(target.path);
        const day = /(\d{4}-\d{2}-\d{2})/.exec(target.path)?.[1] ?? today();
        return {
          brief: `Pull out the actions in "${name}".`,
          question: `Pull out the actions from my notes "${name}".`,
          guidance: ACTIONS_GUIDANCE(day),
          attach: [{ kind: 'page', title: name, path: target.path }],
          answer: {
            describe: 'the actions',
            schema: ACTIONS_SCHEMA,
            use: (value) => actionsSuggestion(ctx, { page: target.path }, parseActions(value)),
          },
        };
      }
      const meeting = (await meetings(ctx)).find((m) => m.path === target.path);
      if (!meeting) throw new Error('This meeting could not be read.');
      const notes = ['notes', 'decisions', 'actions']
        .map((k) => text(meeting.data[k]).trim())
        .join('');
      if (notes === '') throw new Error('Write the meeting notes first.');
      return {
        brief: `Pull out the actions from "${meeting.title}".`,
        question: `Pull out the actions from my meeting "${meeting.title}".`,
        guidance: [
          ACTIONS_GUIDANCE(
            validDay(text(meeting.data['date'])) ? text(meeting.data['date']) : today(),
          ),
          'Follow-ups already listed count as actions too; give them again with who and when if the notes say.',
          '',
          describeMeeting(meeting, true),
        ].join('\n'),
        answer: {
          describe: 'the actions',
          schema: ACTIONS_SCHEMA,
          use: (value) => actionsSuggestion(ctx, { meeting }, parseActions(value)),
        },
      };
    },
  };
}
