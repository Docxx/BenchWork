import type { ModuleContext } from '@core/api';
import { link, relatedEntries, saveEntry, text, validDay, type Entry } from '../research/api';

export function actionLines(value: unknown): string[] {
  return [
    ...new Set(
      text(value)
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s*[-*]\s*(?:\[[ xX]\]\s*)?/, '').trim())
        .filter(Boolean),
    ),
  ];
}
export async function prepareAgenda(
  ctx: ModuleContext,
  meeting: Entry,
  entries: Entry[],
): Promise<void> {
  const linked = await relatedEntries(ctx, meeting, entries);
  const old = text(meeting.data['agenda']);
  const additions = linked
    .filter((entry) => ['experiment', 'question'].includes(entry.type))
    .map(
      (entry) =>
        `${entry.title}: ${text(entry.data['status']) || 'review'}${text(entry.data['conclusion']) ? `\nConclusion: ${text(entry.data['conclusion'])}` : ''}${text(entry.data['next']) || text(entry.data['nextTest']) ? `\nNext: ${text(entry.data['next']) || text(entry.data['nextTest'])}` : ''}`,
    )
    .filter((section) => !old.includes(section));
  if (!additions.length)
    throw new Error('Link experiments or questions first, or the agenda is already up to date.');
  await saveEntry(ctx, meeting, { agenda: [old, ...additions].filter(Boolean).join('\n\n') });
}
async function actionId(meeting: Entry, action: string): Promise<string> {
  const bytes = new TextEncoder().encode(action);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hash = [...new Uint8Array(digest)]
    .slice(0, 10)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `meeting-${text(meeting.data['id']).replace(/[^a-zA-Z0-9]/g, '')}-${hash}`;
}
/** A follow-up to write as a task: what, and who and when if known. */
export interface FollowUp {
  task: string;
  person?: string | null;
  due?: string | null;
}

/** A task line for a follow-up: `- [ ] Order food @Sam 🆔 id 📅 2026-12-01`. */
export function followUpLine(item: FollowUp, id: string | null): string {
  const person = (item.person ?? '')
    .trim()
    .replace(/^@/, '')
    .replace(/[^\p{L}\p{N}._-]+/gu, '-');
  const due = item.due && validDay(item.due) ? item.due : '';
  const task = item.task.replace(/[\r\n]+/g, ' ').trim();
  return `- [ ] ${task}${person ? ` @${person}` : ''}${id ? ` 🆔 ${id}` : ''}${due ? ` 📅 ${due}` : ''}`;
}

/**
 * Writes follow-ups as tasks on the meeting's chosen page, or today's daily
 * page (which then becomes its page). Ones already there are left alone.
 * Returns how many were added, and the page.
 */
export async function writeFollowUps(
  ctx: ModuleContext,
  meeting: Entry,
  items: readonly FollowUp[],
): Promise<{ added: number; path: string }> {
  const target = text(meeting.data['taskTarget']).replace(/^\[\[|\]\]$/g, '');
  const path = target ? await ctx.app.resolveLink(target, meeting.path) : await ctx.app.todayPage();
  if (!path || !path.endsWith('.md'))
    throw new Error('Choose an experiment or a notes page for follow-ups.');
  const body = await ctx.vault.readText(path);
  const lines: string[] = [];
  for (const item of items) {
    const id = await actionId(meeting, item.task.trim());
    if (!body.includes(`🆔 ${id}`)) lines.push(followUpLine(item, id));
  }
  if (lines.length)
    await ctx.app.appendToPage(
      path,
      `\n### Follow-ups: ${meeting.title.replace(/[\r\n]/g, ' ')}\n\n${lines.join('\n')}\n`,
    );
  if (!target) await saveEntry(ctx, meeting, { taskTarget: link(path) });
  return { added: lines.length, path };
}

export async function exportActions(ctx: ModuleContext, meeting: Entry): Promise<number> {
  const actions = actionLines(meeting.data['actions']);
  if (!actions.length) throw new Error('Add follow-ups first.');
  const due = text(meeting.data['due']);
  if (due && !validDay(due)) throw new Error('Choose a valid follow-up date.');
  const { added } = await writeFollowUps(
    ctx,
    meeting,
    actions.map((task) => ({ task, due })),
  );
  return added;
}
