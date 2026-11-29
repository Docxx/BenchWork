/**
 * What Morgan can look up in Tasks: checklist items from every page, open
 * or done, with their due dates and who they are for. Only reads.
 */
import type { AssistantToolSpec } from '@core/api';
import type { TaskStore } from './store';
import { dayOf, sortTasks, type Task } from './tasks';

const pageName = (path: string) => (path.split('/').pop() ?? path).replace(/\.md$/i, '');

/** One task as a line: its box, text, dates, person and page. */
export function describeTask(task: Task, today: string): string {
  const box = task.state === 'done' ? '[x]' : '[ ]';
  const marks = [
    task.state === 'doing' ? 'being worked on' : '',
    task.due
      ? `due ${task.due}${task.state !== 'done' && task.due < today ? ', overdue' : ''}`
      : '',
    task.start ? `starts ${task.start}` : '',
    task.person ? `for @${task.person}` : '',
    task.priority ? `${task.priority} priority` : '',
  ].filter(Boolean);
  return `- ${box} ${task.text}${marks.length > 0 ? ` (${marks.join(', ')})` : ''}, on ${pageName(task.path)}`;
}

type Wanted = 'open' | 'overdue' | 'done' | 'all';

/** The tasks that fit, open ones by due date first. */
export function findTasks(
  tasks: readonly Task[],
  options: { query: string; state: Wanted; person: string; today: string },
): Task[] {
  const words = options.query.toLowerCase().split(/\s+/).filter(Boolean);
  const person = options.person.replace(/^@/, '').toLowerCase();
  return sortTasks(
    tasks.filter((t) => {
      if (options.state === 'open' && t.state === 'done') return false;
      if (options.state === 'done' && t.state !== 'done') return false;
      if (options.state === 'overdue' && (t.state === 'done' || !t.due || t.due >= options.today))
        return false;
      if (person !== '' && (t.person ?? '').toLowerCase() !== person) return false;
      const haystack = `${t.text} ${t.path} ${t.tags.join(' ')}`.toLowerCase();
      return words.every((w) => haystack.includes(w));
    }),
  );
}

export function taskTools(
  store: TaskStore,
  /** Whether the assistant may see a page; tasks on others are left out. */
  readable: (path: string) => boolean,
  now: () => Date = () => new Date(),
): AssistantToolSpec[] {
  return [
    {
      id: 'tasks.find',
      title: 'Tasks',
      description:
        'Lists checklist tasks from every page: open, overdue, done or all, with due dates, who each is for and the page it is on. Done tasks carry no date they were done; the page name (such as a daily page) is the best guide.',
      input: {
        query: { type: 'string', description: 'Words to match in the task or its page, or "".' },
        state: {
          type: 'string',
          description: 'Which tasks: "open", "overdue", "done" or "all". Default "open".',
        },
        person: { type: 'string', description: 'Only tasks for this person (@name), or "".' },
        limit: { type: 'number', description: 'Most tasks to give, 1 to 60. Default 25.' },
      },
      async run(input) {
        await store.load();
        const raw = input['state'];
        const state: Wanted = raw === 'overdue' || raw === 'done' || raw === 'all' ? raw : 'open';
        const limitRaw = input['limit'];
        const limit = Math.max(
          1,
          Math.min(typeof limitRaw === 'number' ? Math.floor(limitRaw) : 25, 60),
        );
        const today = dayOf(now());
        const all = findTasks(
          store.all().filter((t) => readable(t.path)),
          {
            query: typeof input['query'] === 'string' ? input['query'] : '',
            person: typeof input['person'] === 'string' ? input['person'] : '',
            state,
            today,
          },
        );
        if (all.length === 0) return { text: 'No task matches.' };
        const shown = all.slice(0, limit);
        const pages = [...new Set(shown.map((t) => t.path))];
        return {
          text: [
            `Today is ${today}. ${String(all.length)} task${all.length === 1 ? '' : 's'} match${all.length === 1 ? 'es' : ''}${all.length > limit ? `; the first ${String(limit)}` : ''}:`,
            ...shown.map((t) => describeTask(t, today)),
          ].join('\n'),
          sources: pages.map((path) => ({ path, title: pageName(path) })),
        };
      },
    },
  ];
}
