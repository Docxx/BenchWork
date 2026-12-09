import { describe, expect, it } from 'vitest';
import { readStock } from './records';
import { emptyFilter, filtering, filterStocks, isArchived, stockKinds } from './stockFilter';

const stock = (name: string, data: Record<string, unknown> = {}) =>
  readStock(`Fly room/Stocks/${name}.flystock.yaml`, { status: 'Healthy', ...data });

// Names and genotypes as they appear in Ray's list.
const STOCKS = [
  stock('daGS', { genotype: '+ ; + ; daGS ; +', role: 'Driver' }),
  stock('elav-Gal4; tub-Gal80ts', { genotype: '+ ; + ; elav-Gal4 tub-Gal80ts ; +' }),
  stock('GeneSwitch-Gal4 (GSG2326)', {
    genotype: 'w ; Switch2-Gal4 (GSG2326) ; + ; +',
    status: 'Dead',
  }),
  stock('GS-Atpalpha', { genotype: 'w ; P{Switch2}Atpalpha[GSG3285-1] ; + ; +' }),
  stock('Drs-GFP; UAS-PGRP-LE', {
    genotype: 'P{Drs-GFP}1, y w ; P{UAS-PGRP-LE} ; + ; +',
    status: 'Quarantine',
    role: 'Effector',
  }),
  stock('GMR-Gal4', { genotype: 'w ; P{GAL4-ninaE.GMR}12/CyO ; + ; +', tags: ['Eye'] }),
  stock('OreR', { genotype: '+ ; + ; + ; +', role: 'Control' }),
];
const nth = (i: number) => {
  const s = STOCKS[i];
  if (!s) throw new Error(`No stock ${String(i)}`);
  return s;
};
const names = (list: { name: string }[]) => list.map((s) => s.name);

describe('stockKinds', () => {
  it('reads what a line is from its genotype and name', () => {
    expect(stockKinds(nth(0))).toEqual(['GeneSwitch']);
    expect(stockKinds(nth(1))).toEqual(['Gal4', 'Gal80']);
    expect(stockKinds(nth(2))).toEqual(['Gal4', 'GeneSwitch']);
    expect(stockKinds(nth(3))).toEqual(['GeneSwitch']);
    expect(stockKinds(nth(4))).toEqual(['UAS', 'Reporter']);
    expect(stockKinds(nth(5))).toEqual(['Gal4', 'Balancer']);
    expect(stockKinds(nth(6))).toEqual([]);
  });

  it('knows elav-GS as GeneSwitch but not an ordinary word ending in gs', () => {
    expect(stockKinds(stock('elav-GS'))).toContain('GeneSwitch');
    expect(stockKinds(stock('bugs and drugs'))).not.toContain('GeneSwitch');
  });
});

describe('filterStocks', () => {
  it('leaves dead stocks out of the list and puts them in the archive', () => {
    expect(isArchived(nth(2))).toBe(true);
    expect(names(filterStocks(STOCKS, emptyFilter()))).not.toContain('GeneSwitch-Gal4 (GSG2326)');
    expect(names(filterStocks(STOCKS, emptyFilter(), { archived: true }))).toEqual([
      'GeneSwitch-Gal4 (GSG2326)',
    ]);
  });

  it('shows the kinds asked for, any of them', () => {
    const shown = filterStocks(STOCKS, { ...emptyFilter(), kinds: ['GeneSwitch', 'UAS'] });
    expect(names(shown)).toEqual(['daGS', 'GS-Atpalpha', 'Drs-GFP; UAS-PGRP-LE']);
  });

  it('narrows across groups: a Gal4 line in quarantine', () => {
    expect(
      names(filterStocks(STOCKS, { ...emptyFilter(), kinds: ['Gal4'], status: 'Quarantine' })),
    ).toEqual([]);
    expect(names(filterStocks(STOCKS, { ...emptyFilter(), status: 'Quarantine' }))).toEqual([
      'Drs-GFP; UAS-PGRP-LE',
    ]);
  });

  it('filters by what a stock is kept for, by tag and by text', () => {
    expect(names(filterStocks(STOCKS, { ...emptyFilter(), roles: ['Driver', 'Control'] }))).toEqual(
      ['daGS', 'OreR'],
    );
    expect(names(filterStocks(STOCKS, { ...emptyFilter(), tags: ['Eye'] }))).toEqual(['GMR-Gal4']);
    expect(names(filterStocks(STOCKS, { ...emptyFilter(), query: 'atpalpha' }))).toEqual([
      'GS-Atpalpha',
    ]);
  });

  it('filters the archive the same way, ignoring the status', () => {
    const filter = { ...emptyFilter(), kinds: ['UAS' as const], status: 'Healthy' };
    expect(filterStocks(STOCKS, filter, { archived: true })).toEqual([]);
    expect(
      names(filterStocks(STOCKS, { ...filter, kinds: ['GeneSwitch'] }, { archived: true })),
    ).toEqual(['GeneSwitch-Gal4 (GSG2326)']);
  });

  it('says when anything is narrowing the list', () => {
    expect(filtering(emptyFilter())).toBe(false);
    expect(filtering({ ...emptyFilter(), query: '  ' })).toBe(false);
    expect(filtering({ ...emptyFilter(), kinds: ['UAS'] })).toBe(true);
  });
});
