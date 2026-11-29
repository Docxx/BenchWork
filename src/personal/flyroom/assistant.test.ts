// @vitest-environment node
import type { AssistantToolSpec, ModuleContext } from '@core/api';
import { flipDue, findStocks, flyActions, flyTools } from './assistant';
import { readCross, readStock } from './records';
import { addDays } from './schedule';
import { defaultSettings, today, type FlyStore } from './store';

const stock = (name: string, data: Record<string, unknown>) =>
  readStock(`Fly room/Stocks/${name}.flystock.yaml`, data);

const STOCKS = [
  stock('Drs-GFP', {
    genotype: 'w1118 ; Drs-GFP/CyO ; +',
    location: 'Rack 2',
    flipEvery: 14,
    lastFlipped: addDays(today(), -15),
    tags: ['Toll'],
  }),
  stock('Myd88-KO', {
    genotype: '+ ; + ; Myd88/TM6B',
    location: 'Rack 3',
    flipEvery: 21,
    lastFlipped: addDays(today(), -18),
  }),
  stock('Old', { genotype: '+', status: 'dead', flipEvery: 7, lastFlipped: '2026-01-01' }),
];

const CROSSES = [
  readCross('Fly room/Crosses/Toll test.flycross.yaml', {
    motherGenotype: 'w1118 ; Drs-GFP/CyO ; +',
    fatherGenotype: '+ ; + ; Myd88/TM6B',
    setUp: today(),
    temperature: 25,
    status: 'Set up',
    wanted: 'Drs-GFP ; Myd88',
  }),
  readCross('Fly room/Crosses/Old.flycross.yaml', { status: 'Done', setUp: '2026-01-01' }),
];

function tools(readable: (path: string) => boolean = () => true): Map<string, AssistantToolSpec> {
  const store = {
    snapshot: () => ({
      stocks: STOCKS,
      crosses: CROSSES,
      lines: [],
      settings: defaultSettings(),
      loaded: true,
    }),
  } as unknown as FlyStore;
  return new Map(
    flyTools({ assistant: { readable } } as unknown as ModuleContext, store).map((t) => [t.id, t]),
  );
}

async function run(id: string, input: Record<string, unknown>) {
  const tool = tools().get(id);
  if (!tool) throw new Error(`No tool ${id}`);
  return tool.run(input);
}

describe("Fly room's tools for the assistant", () => {
  it('have ids and inputs the assistant accepts', () => {
    for (const tool of tools().values()) {
      expect(tool.id).toMatch(/^flyroom\.[A-Za-z]+$/);
      expect(tool.description.length).toBeGreaterThan(40);
    }
  });

  it('find stocks by any detail, every word matching', async () => {
    expect(findStocks(STOCKS, 'cyo rack').map((s) => s.name)).toEqual(['Drs-GFP']);
    expect(findStocks(STOCKS, 'toll').map((s) => s.name)).toEqual(['Drs-GFP']);
    const out = await run('flyroom.findStock', { query: 'TM6B' });
    expect(out.text).toContain('Myd88-KO: + ; + ; Myd88/TM6B');
    expect(out.text).toContain('kept at Rack 3');
    expect(out.sources).toEqual([
      { path: 'Fly room/Stocks/Myd88-KO.flystock.yaml', title: 'Myd88-KO' },
    ]);
    expect((await run('flyroom.findStock', { query: 'nothing' })).text).toContain('No fly stock');
  });

  it('list living stocks due a flip, overdue first', async () => {
    expect(flipDue(STOCKS[0] ?? stock('x', {}))).toBe(addDays(today(), -1));
    const out = await run('flyroom.flipsDue', { within_days: 7 });
    expect(out.text.split('\n')).toEqual([
      `Drs-GFP: due ${addDays(today(), -1)} (overdue), at Rack 2`,
      `Myd88-KO: due ${addDays(today(), 3)}, at Rack 3`,
    ]);
  });

  it('list crosses under way with their next step', async () => {
    const out = await run('flyroom.crosses', {});
    expect(out.text).toContain('Toll test (Set up');
    expect(out.text).toContain(`Next: Move the parents to a fresh vial on ${addDays(today(), 3)}`);
    expect(out.text).not.toContain('Old');
  });

  it('work out a cross from stock names, with markers and deaths', async () => {
    const out = await run('flyroom.workOutCross', { mother: 'Drs-GFP', father: 'Myd88-KO' });
    expect(out.text).toContain('Mother: w1118 ; Drs-GFP/CyO');
    expect(out.text).toContain('Surviving progeny:');
    expect(out.text).toContain('shows Cy');
    expect(out.sources?.map((s) => s.title)).toEqual(['Drs-GFP', 'Myd88-KO']);
    expect((await run('flyroom.workOutCross', { mother: '', father: 'x' })).text).toBe(
      'Give both parents.',
    );
  });
});

describe("Fly room's options for the assistant", () => {
  const store = {
    snapshot: () => ({
      stocks: STOCKS,
      crosses: CROSSES,
      lines: [],
      settings: defaultSettings(),
      loaded: true,
    }),
  } as unknown as FlyStore;
  const actions = new Map(flyActions(store).map((a) => [a.id, a]));

  it('check a cross with its parents, what is wanted and its next step', async () => {
    const check = actions.get('flyroom.checkCross');
    const path = 'Fly room/Crosses/Toll test.flycross.yaml';
    expect(check?.shows?.({ path })).toBe(true);
    expect(check?.shows?.({ path: 'Fly room/Stocks/x.flystock.yaml' })).toBe(false);
    const request = await check?.ask({ path });
    expect(request?.brief).toBe('Check the cross "Toll test".');
    expect(request?.question).toContain('Mother: w1118 ; Drs-GFP/CyO ; +');
    expect(request?.question).toContain('Wanted: Drs-GFP ; Myd88');
    expect(() => check?.ask({ path: 'Fly room/Crosses/Gone.flycross.yaml' })).toThrow(
      'could not be found',
    );
  });

  it('ask which stocks a line plan needs, only on line plans', () => {
    const stocks = actions.get('flyroom.stocksForLine');
    expect(stocks?.shows?.({ path: 'Fly room/Transgenic lines/A.flyline.yaml' })).toBe(true);
    expect(stocks?.shows?.({ path: 'Fly room/Crosses/A.flycross.yaml' })).toBe(false);
  });
});

it('leaves out stocks and crosses the assistant may not read', async () => {
  const hidden = tools((path) => !path.includes('Myd88') && !path.includes('Toll test'));
  const stocks = await hidden.get('flyroom.findStock')?.run({ query: '' });
  expect(stocks?.text).toContain('Drs-GFP');
  expect(stocks?.text).not.toContain('Myd88');
  const crosses = await hidden.get('flyroom.crosses')?.run({ query: '' });
  expect(crosses?.text).toBe('No cross matches.');
  // A stock it may not read is not looked up by name either.
  const worked = await hidden
    .get('flyroom.workOutCross')
    ?.run({ mother: 'Myd88-KO', father: 'Drs-GFP' });
  expect(worked?.sources?.map((s) => s.title)).toEqual(['Drs-GFP']);
});
