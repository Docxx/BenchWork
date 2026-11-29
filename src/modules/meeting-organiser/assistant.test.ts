// @vitest-environment node
import type { ModuleContext } from '@core/api';
import { addUnderHeading } from '../../core/pages/sections';
import type { Entry } from '../research/api';
import {
  ACTIONS_SCHEMA,
  actionsAction,
  describeMeeting,
  meetingTools,
  parseActions,
  previousMeeting,
  prepareAction,
} from './assistant';

const meeting = (path: string, data: Record<string, unknown>): Entry => ({
  path,
  title: (path.split('/').pop() ?? '').replace(/\.meeting\.yaml$/, ''),
  type: 'meeting',
  changed: null,
  source: '',
  error: null,
  data,
});

const OLD = meeting('Research/Meetings/Sam 1.meeting.yaml', {
  date: '2026-11-02',
  participants: 'Sam, Ray',
  notes: 'Drs-GFP looked weak.',
  actions: 'Repeat the stain',
});
const OTHER = meeting('Research/Meetings/Lab.meeting.yaml', {
  date: '2026-11-10',
  participants: 'Whole lab',
});
const NOW = meeting('Research/Meetings/Sam 2.meeting.yaml', {
  date: '2026-11-16',
  participants: 'Sam and Ray',
  agenda: 'Thesis plan',
  notes: 'Sam will order the balancers by Friday. Ray to repeat the stain.',
});

/** A vault of records and pages, with just what the meeting options use. */
function setup(records: Entry[], pages: Record<string, string> = {}) {
  const data = new Map(records.map((r) => [r.path, { ...r.data }]));
  const files = new Map(Object.entries(pages));
  const read = (path: string) => files.get(path) ?? JSON.stringify(data.get(path) ?? null);
  const ctx = {
    assistant: { readable: (path: string) => !path.startsWith('Private/') },
    app: {
      items: () =>
        Promise.resolve([
          ...records.map(({ path, title, type, changed }) => ({ path, title, type, changed })),
        ]),
      todayPage: () => Promise.resolve('Daily/2026-11-16.md'),
      resolveLink: (target: string) => Promise.resolve(target),
      appendToPage: (path: string, md: string, options?: { under?: string }) => {
        const old = files.get(path) ?? '';
        files.set(path, options?.under ? addUnderHeading(old, options.under, md) : old + md);
        return Promise.resolve();
      },
    },
    vault: {
      readText: (path: string) => Promise.resolve(read(path)),
      readRecord: (path: string) => Promise.resolve({ data: data.get(path) ?? {}, error: null }),
      keepSnapshot: () => Promise.resolve(),
      updateRecord: (path: string, changes: Record<string, unknown>) => {
        data.set(path, { ...data.get(path), ...changes });
        return Promise.resolve();
      },
    },
  } as unknown as ModuleContext;
  return { ctx, data, files };
}

describe('meetings for Morgan', () => {
  it('finds the last meeting with the same people, else the last one before', () => {
    expect(previousMeeting([OLD, OTHER, NOW], NOW)?.path).toBe(OLD.path);
    expect(previousMeeting([OTHER, NOW], NOW)?.path).toBe(OTHER.path);
    expect(previousMeeting([NOW], NOW)).toBeNull();
  });

  it('describes a meeting with only the parts that have words', () => {
    const text = describeMeeting(OLD, true);
    expect(text).toContain('Sam 1: 2026-11-02 with Sam, Ray');
    expect(text).toContain('Notes:\nDrs-GFP looked weak.');
    expect(text).not.toContain('Agenda');
  });
});

describe('meetings in private folders', () => {
  it('are left out of the tools and never used as the last meeting', async () => {
    const hiddenOld = { ...OLD, path: 'Private/Sam 1.meeting.yaml' };
    const { ctx } = setup([hiddenOld, OTHER, NOW]);
    const request = await prepareAction(ctx).ask({ path: NOW.path });
    expect(request?.guidance).not.toContain('Repeat the stain');
    expect(request?.guidance).toContain('since the last meeting on 2026-11-10');
    const [list] = meetingTools(ctx);
    const found = await list?.run({});
    expect(found?.text).not.toContain('Sam 1');
    expect(found?.text).toContain('Sam 2');
  });
});

describe('Prepare for this meeting', () => {
  it('sends the last meeting, and adds the draft after the agenda already there', async () => {
    const { ctx, data } = setup([OLD, OTHER, NOW]);
    const action = prepareAction(ctx);
    expect(action.shows?.({ path: NOW.path })).toBe(true);
    expect(action.shows?.({ path: 'Notes.md' })).toBe(false);
    const request = await action.ask({ path: NOW.path });
    expect(request?.brief).toBe('Prepare for "Sam 2".');
    expect(request?.guidance).toContain('since the last meeting on 2026-11-02');
    expect(request?.guidance).toContain('Repeat the stain');

    const offered = await request?.answer?.use({ agenda: '- Stain repeat\n  - [[Lab/Stain]]' });
    expect(await offered?.choices[0]?.run([])).toBe(NOW.path);
    expect(data.get(NOW.path)?.['agenda']).toBe('Thesis plan\n\n- Stain repeat\n  - [[Lab/Stain]]');
  });
});

describe('Pull out the actions', () => {
  it('asks for closed answers, and keeps only real tasks and dates', () => {
    const closed = (schema: unknown): boolean => {
      if (typeof schema !== 'object' || schema === null) return true;
      const s = schema as Record<string, unknown>;
      if (s['type'] === 'object' && s['additionalProperties'] !== false) return false;
      return Object.values(s).every(closed);
    };
    expect(closed(ACTIONS_SCHEMA)).toBe(true);
    expect(
      parseActions({
        items: [
          { task: ' Order  balancers ', person: '@Sam', due: '2026-11-20' },
          { task: 'order balancers', person: '', due: '' },
          { task: 'Repeat the stain', person: '', due: 'Friday' },
          { task: '', person: 'x', due: '' },
        ],
      }),
    ).toEqual([
      { task: 'Order balancers', person: 'Sam', due: '2026-11-20' },
      { task: 'Repeat the stain', person: null, due: null },
    ]);
  });

  it('adds ticked actions from a meeting as tasks and to its follow-ups', async () => {
    const { ctx, data, files } = setup([NOW], { 'Daily/2026-11-16.md': '# Monday\n' });
    const request = await actionsAction(ctx, 'meeting').ask({ path: NOW.path });
    expect(request?.guidance).toContain('The meeting was on 2026-11-16');
    expect(request?.guidance).toContain('Sam will order the balancers');
    const offered = await request?.answer?.use({
      items: [
        { task: 'Order balancers', person: 'Sam', due: '2026-11-20' },
        { task: 'Repeat the stain', person: 'Ray', due: '' },
      ],
    });
    expect(offered?.pick?.items).toEqual([
      'Order balancers (@Sam), by 2026-11-20',
      'Repeat the stain (@Ray)',
    ]);
    expect(await offered?.choices[0]?.run([0])).toBe('Daily/2026-11-16.md');
    const page = files.get('Daily/2026-11-16.md') ?? '';
    expect(page).toContain('### Follow-ups: Sam 2');
    expect(page).toMatch(/- \[ \] Order balancers @Sam 🆔 meeting-\S+ 📅 2026-11-20/u);
    expect(page).not.toContain('Repeat the stain');
    expect(data.get(NOW.path)?.['actions']).toBe('Order balancers');
    expect(data.get(NOW.path)?.['taskTarget']).toBe('[[Daily/2026-11-16.md]]');
  });

  it('says to write notes first on an empty meeting', async () => {
    const empty = meeting('Research/Meetings/New.meeting.yaml', { date: '2026-11-20' });
    const { ctx } = setup([empty]);
    await expect(actionsAction(ctx, 'meeting').ask({ path: empty.path })).rejects.toThrow(
      'Write the meeting notes first.',
    );
  });

  it('adds actions from a page under its Actions heading, once', async () => {
    const { ctx, files } = setup([], {
      'Daily/2026-11-16.md': '# Supervision\n\nSam to check the crosses.\n',
    });
    const action = actionsAction(ctx, 'page');
    expect(action.shows?.({ path: 'Daily/2026-11-16.md' })).toBe(true);
    const request = await action.ask({ path: 'Daily/2026-11-16.md' });
    expect(request?.attach?.[0]).toMatchObject({ kind: 'page', path: 'Daily/2026-11-16.md' });
    expect(request?.guidance).toContain('The meeting was on 2026-11-16');
    const offered = await request?.answer?.use({
      items: [{ task: 'Check the crosses', person: 'Sam', due: '' }],
    });
    await offered?.choices[0]?.run([0]);
    await offered?.choices[0]?.run([0]);
    expect(files.get('Daily/2026-11-16.md')).toBe(
      '# Supervision\n\nSam to check the crosses.\n\n## Actions\n\n- [ ] Check the crosses @Sam\n',
    );
    const none = await request?.answer?.use({ items: [] });
    expect(none?.choices).toEqual([]);
  });
});
