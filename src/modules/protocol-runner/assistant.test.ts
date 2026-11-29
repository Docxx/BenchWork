// @vitest-environment node
import type { Entry } from '../research/api';
import { compareAction, describeRun, protocolOf } from './assistant';

const RUN: Entry = {
  path: 'Research/Runs/Toll stain 2.run.yaml',
  title: 'Toll stain 2',
  type: 'run',
  changed: null,
  source: '',
  error: null,
  data: {
    protocol: '[[Protocols/Toll stain.workflowprotocol.yaml]]',
    protocolVersion: '3',
    start: '2026-11-02',
    status: 'running',
    steps: [
      {
        id: 'a',
        title: 'Fix',
        offset: 0,
        minutes: 20,
        done: true,
        notes: 'Used fresh PFA',
        completedAt: '2026-11-02',
      },
      { id: 'b', title: 'Stain', offset: 1, minutes: 60, done: false, notes: '' },
    ],
  },
};

describe('protocol runs for the assistant', () => {
  it('summarise a run with its progress and next step', () => {
    expect(protocolOf(RUN)).toBe('Protocols/Toll stain.workflowprotocol.yaml');
    expect(describeRun(RUN, false)).toBe(
      [
        'Toll stain 2: Protocols/Toll stain.workflowprotocol.yaml (version 3)',
        'Status running, started 2026-11-02, 1 of 2 steps done',
        'Next: Stain on 2026-11-03',
      ].join('\n'),
    );
  });

  it('give every step with its day, notes and whether it was done', () => {
    const full = describeRun(RUN, true);
    expect(full).toContain('- Fix, day 2026-11-02, 20 min: done 2026-11-02. Notes: Used fresh PFA');
    expect(full).toContain('- Stain, day 2026-11-03, 60 min: not done');
  });
});

it('asks what went differently last time, about this run', async () => {
  const action = compareAction();
  expect(action.shows?.({ path: RUN.path })).toBe(true);
  const request = await action.ask({ path: RUN.path });
  expect(request?.brief).toBe('What went differently last time I ran "Toll stain 2"?');
  expect(request?.question).toContain('Research/Runs/Toll stain 2.run.yaml');
});
