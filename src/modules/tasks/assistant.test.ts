// @vitest-environment node
import { taskTools } from './assistant';
import type { TaskStore } from './store';
import { readTasks } from './tasks';

const PAGE = [
  '- [ ] Order balancers @Sam 📅 2026-11-10',
  '- [ ] Write methods 📅 2026-12-01 ⏫',
  '- [x] Repeat the stain',
  '- [ ] Flip stocks #doing',
].join('\n');

const store = {
  load: () => Promise.resolve(),
  all: () => readTasks('Daily/2026-11-16.md', PAGE),
} as unknown as TaskStore;

const [tool] = taskTools(
  store,
  () => true,
  () => new Date(2026, 10, 16, 9),
);

describe('tasks for Morgan', () => {
  it('lists open tasks, saying which are overdue and for whom', async () => {
    const found = await tool?.run({});
    expect(found?.text).toBe(
      [
        'Today is 2026-11-16. 3 tasks match:',
        '- [ ] Order balancers (due 2026-11-10, overdue, for @Sam), on 2026-11-16',
        '- [ ] Write methods (due 2026-12-01, high priority), on 2026-11-16',
        '- [ ] Flip stocks (being worked on), on 2026-11-16',
      ].join('\n'),
    );
    expect(found?.sources).toEqual([{ path: 'Daily/2026-11-16.md', title: '2026-11-16' }]);
  });

  it('finds overdue, done, a person’s, or by words', async () => {
    expect((await tool?.run({ state: 'overdue' }))?.text).toContain('Order balancers');
    expect((await tool?.run({ state: 'overdue' }))?.text).not.toContain('Write methods');
    expect((await tool?.run({ state: 'done' }))?.text).toContain('- [x] Repeat the stain');
    expect((await tool?.run({ person: '@sam' }))?.text).toContain('1 task matches');
    expect((await tool?.run({ query: 'methods' }))?.text).toContain('Write methods');
    expect((await tool?.run({ query: 'nothing like it' }))?.text).toBe('No task matches.');
  });
});

it('leaves out tasks on pages the assistant may not read', async () => {
  const mixed = {
    load: () => Promise.resolve(),
    all: () => [
      ...readTasks('Daily/2026-11-16.md', '- [ ] Order balancers'),
      ...readTasks('Private/Health.md', '- [ ] Book the appointment'),
    ],
  } as unknown as TaskStore;
  const [only] = taskTools(
    mixed,
    (path) => !path.startsWith('Private/'),
    () => new Date(2026, 10, 16, 9),
  );
  const found = await only?.run({ state: 'all' });
  expect(found?.text).toContain('Order balancers');
  expect(found?.text).not.toContain('appointment');
  expect(found?.sources?.map((s) => s.path)).toEqual(['Daily/2026-11-16.md']);
});
