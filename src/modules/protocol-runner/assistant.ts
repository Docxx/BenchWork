/**
 * What Morgan can look up about protocol runs: the runs there are, and one
 * run in full with each step's day, whether it is done and its notes. Only
 * reads.
 */
import type { AssistantActionSpec, AssistantToolSpec, ModuleContext } from '@core/api';
import { addDays, loadEntries, stepsOf, text, validDay, type Entry } from '../research/api';

const words = (value: unknown) =>
  (typeof value === 'string' ? value : '')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w !== '');

/** A run's protocol, from its `[[link]]`, without brackets. */
export function protocolOf(run: Entry): string {
  return text(run.data['protocol']).replace(/^\[\[|\]\]$/g, '');
}

export function describeRun(run: Entry, full: boolean): string {
  const start = text(run.data['start']);
  const steps = stepsOf(run.data['steps']);
  const done = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);
  const head = [
    `${run.title}: ${protocolOf(run) || 'no protocol'}${text(run.data['protocolVersion']) ? ` (version ${text(run.data['protocolVersion'])})` : ''}`,
    `Status ${text(run.data['status']) || 'not set'}, started ${start || 'not set'}, ${String(done)} of ${String(steps.length)} steps done`,
    !full && next
      ? `Next: ${next.title}${validDay(start) ? ` on ${addDays(start, next.offset)}` : ''}`
      : '',
  ];
  if (!full) return head.filter(Boolean).join('\n');
  return [
    ...head.filter(Boolean),
    ...steps.map(
      (s) =>
        `- ${s.title}${validDay(start) ? `, day ${addDays(start, s.offset)}` : ''}${s.minutes ? `, ${String(s.minutes)} min` : ''}: ${s.done ? `done${s.completedAt ? ` ${s.completedAt}` : ''}` : 'not done'}${s.notes ? `. Notes: ${s.notes}` : ''}`,
    ),
    text(run.data['notes']) && `Run notes: ${text(run.data['notes'])}`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** Runs the assistant may see, newest first: none from private folders. */
async function runs(ctx: ModuleContext): Promise<Entry[]> {
  return (await loadEntries(ctx))
    .filter((e) => e.type === 'run' && ctx.assistant.readable(e.path))
    .sort((a, b) => text(b.data['start']).localeCompare(text(a.data['start'])));
}

export function runTools(ctx: ModuleContext): AssistantToolSpec[] {
  return [
    {
      id: 'protocol-runner.runs',
      title: 'Protocol runs',
      description:
        "Lists protocol runs, newest first, with their protocol, status, start day, progress and next step. Filter by words in the run's or protocol's name.",
      input: {
        query: { type: 'string', description: 'Words to match, or "" for all.' },
        limit: { type: 'number', description: 'Most runs to give, 1 to 30. Default 10.' },
      },
      async run(input) {
        const wanted = words(input['query']);
        const raw = input['limit'];
        const limit = Math.max(1, Math.min(typeof raw === 'number' ? Math.floor(raw) : 10, 30));
        const found = (await runs(ctx))
          .filter((r) => {
            const name = `${r.title} ${protocolOf(r)}`.toLowerCase();
            return wanted.every((w) => name.includes(w));
          })
          .slice(0, limit);
        if (found.length === 0) return { text: 'No protocol run matches.' };
        return {
          text: found.map((r) => describeRun(r, false)).join('\n\n'),
          sources: found.map((r) => ({ path: r.path, title: r.title })),
        };
      },
    },
    {
      id: 'protocol-runner.run',
      title: 'A protocol run in full',
      description:
        'Gives one protocol run in full: each step with its day, length, whether and when it was done, and its notes. Name the run, or give its path from the list of runs.',
      input: { run: { type: 'string', description: "The run's name or path." } },
      required: ['run'],
      async run(input) {
        const wanted = typeof input['run'] === 'string' ? input['run'].trim().toLowerCase() : '';
        const all = await runs(ctx);
        const run =
          all.find((r) => r.path.toLowerCase() === wanted) ??
          all.find((r) => r.title.toLowerCase() === wanted) ??
          all.find((r) => r.title.toLowerCase().includes(wanted));
        if (!run) return { text: `No run is called ${wanted}.` };
        return { text: describeRun(run, true), sources: [{ path: run.path, title: run.title }] };
      },
    },
  ];
}

/** "What went differently last time?" on a run. */
export function compareAction(): AssistantActionSpec {
  return {
    id: 'protocol-runner.compare',
    label: 'What went differently last time?',
    where: 'run',
    shows: (target) => target.path.toLowerCase().endsWith('.run.yaml'),
    ask(target) {
      const name = (target.path.split('/').pop() ?? target.path).replace(/\.run\.yaml$/i, '');
      return {
        brief: `What went differently last time I ran "${name}"?`,
        question: [
          `Compare my protocol run "${name}" (${target.path}) with the earlier runs of the same protocol.`,
          '',
          'Read this run and the most recent earlier runs with the tools, and any notes they link to. Say what went differently last time: steps changed, added or left out, timing, the protocol version, and what the notes say about problems or results. Then say what to watch for in this run. Keep it short, and say plainly if there is no earlier run.',
        ].join('\n'),
      };
    },
  };
}
