import { text } from './records';
import { addDays } from './schedule';

export const LINE_KIND = 'flyline';
export const LINE_FOLDER = 'Fly room/Transgenic lines';
export const GROUPS = ['Virgin females', 'Other females', 'Males', 'Mixed', 'Other'] as const;
/** Flies collected on one day for a collection, and the crosses set up with them. */
export interface Batch {
  id: string;
  /** `YYYY-MM-DD`. */
  date: string;
  count: number;
  /** Paths of the crosses set up from this batch. */
  crosses: string[];
}
export interface Collection {
  id: string;
  group: string;
  count: string;
  source: string;
  reason: string;
  neededBy?: string;
  actual?: string;
  resolution?: string;
  note?: string;
  carried?: boolean;
  /** What was collected, day by day. `actual` is their total. */
  batches?: Batch[];
}
export interface LineStep {
  id: string;
  title: string;
  days: number;
  collections: Collection[];
  done: boolean;
  completedOn?: string;
  /** When it actually started, if not when the step before it finished. */
  startedOn?: string;
  remainderStep?: boolean;
}
export interface LinePlan {
  template?: boolean;
  name: string;
  start: string;
  steps: LineStep[];
}
export interface SavedLine extends LinePlan {
  path: string;
}
export function newStep(): LineStep {
  return { id: crypto.randomUUID(), title: '', days: 0, collections: [], done: false };
}

function rows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
    : [];
}

export function readLine(path: string, data: Record<string, unknown>): SavedLine {
  return {
    path,
    template: data['template'] === true,
    name: text(data['name']) || (path.split('/').pop() || path).replace(/\.flyline\.yaml$/i, ''),
    start: text(data['start']),
    steps: rows(data['steps']).map((s, index) => ({
      id: text(s['id']) || String(index),
      title: text(s['title']),
      days: Math.max(0, Math.floor(Number(s['days']) || 0)),
      done: s['done'] === true,
      completedOn: text(s['completedOn']),
      startedOn: text(s['startedOn']),
      remainderStep: s['remainderStep'] === true,
      collections: rows(s['collections']).map((c, i) => ({
        id: text(c['id']) || String(i),
        group: c['group'] === 'Females' ? 'Other females' : text(c['group']),
        neededBy: text(c['neededBy']),
        actual: text(c['actual']),
        resolution: text(c['resolution']),
        note: text(c['note']),
        carried: c['carried'] === true,
        count: text(c['count']),
        source: text(c['source']),
        reason: text(c['reason']),
        batches: rows(c['batches']).map((b, j) => ({
          id: text(b['id']) || `${String(i)}-${String(j)}`,
          date: text(b['date']).slice(0, 10),
          count: Math.max(0, Math.floor(Number(b['count']) || 0)),
          crosses: Array.isArray(b['crosses'])
            ? b['crosses'].filter((x): x is string => typeof x === 'string')
            : [],
        })),
      })),
    })),
  };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * When each step runs. A step starts when the one before it finished, or on
 * the day it actually started; a finished step ends on the day it was done,
 * earlier or later than planned, and the steps after it follow.
 */
export function scheduleLine(plan: LinePlan) {
  let day = plan.start;
  return plan.steps.map((step) => {
    const start = DAY.test(step.startedOn ?? '') ? (step.startedOn ?? day) : day;
    const planned = addDays(start, step.days);
    const end =
      step.done && DAY.test(step.completedOn ?? '') && (step.completedOn ?? '') >= start
        ? (step.completedOn ?? planned)
        : planned;
    day = end;
    return { step, start, end };
  });
}

/** How many were collected: the batches' total, or the count typed before batches. */
export function collected(c: Collection): number {
  if (c.batches && c.batches.length > 0) return c.batches.reduce((n, b) => n + b.count, 0);
  const typed = Number(c.actual);
  return Number.isFinite(typed) && typed > 0 ? Math.floor(typed) : 0;
}

/** A collection with its batches changed, and its total kept with them. */
export function withBatches(c: Collection, batches: Batch[]): Collection {
  const sorted = [...batches].sort((a, b) => a.date.localeCompare(b.date));
  const next = { ...c, batches: sorted };
  return { ...next, actual: sorted.length > 0 ? String(collected(next)) : (c.actual ?? '') };
}

/** Changes one step of a plan. */
export function changeStep(
  plan: LinePlan,
  id: string,
  change: (s: LineStep) => LineStep,
): LinePlan {
  return { ...plan, steps: plan.steps.map((s) => (s.id === id ? change(s) : s)) };
}

export function cleanCopy(plan: LinePlan, start: string, template: boolean): LinePlan {
  return {
    name: template ? plan.name + ' template' : '',
    template,
    start,
    steps: plan.steps
      .filter((s) => !s.remainderStep || s.collections.some((c) => !c.carried))
      .map((s) => ({
        ...s,
        done: false,
        completedOn: '',
        startedOn: '',
        collections: s.collections
          .filter((c) => !c.carried)
          .map((c) => ({
            ...c,
            actual: '',
            batches: [],
            resolution: '',
            note: '',
          })),
      })),
  };
}

export function completeStep(plan: LinePlan, current: LineStep, date: string): LinePlan {
  const index = plan.steps.findIndex((s) => !s.done);
  if (plan.template || plan.steps[index]?.id !== current.id)
    throw new Error('Open the next unfinished step.');
  // Whatever was collected is accepted; a shortfall is carried only if asked.
  const remainder: Collection[] = [];
  for (const c of current.collections) {
    const missing = Number(c.count) - collected(c);
    if (missing > 0 && c.resolution === 'carry') {
      remainder.push({
        ...c,
        id: crypto.randomUUID(),
        count: String(missing),
        actual: '',
        batches: [],
        resolution: '',
        note: '',
        carried: true,
      });
    }
  }
  const steps = [...plan.steps];
  steps[index] = { ...current, done: true, completedOn: date };
  if (remainder.length) {
    const following = steps[index + 1] ?? {
      ...newStep(),
      title: 'Collect remainder',
      remainderStep: true,
    };
    steps[index + 1] = { ...following, collections: [...following.collections, ...remainder] };
  }
  return { ...plan, steps };
}
