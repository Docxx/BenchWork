import {
  assumedFacts,
  checkRecords,
  countBySeverity,
  duplicates,
  factsInProse,
  flipsOverdue,
  forStock,
  importLeftovers,
  lostButUsed,
  namedWithoutRecord,
  numbersThatCannotBeRight,
  pagesDisagree,
  quarantines,
  unmarkedTransgenes,
  withoutLabels,
  type CheckInput,
} from './check';
import { readStock, type Stock } from './records';
import type { SavedLine } from './lines';

function stock(name: string, data: Record<string, unknown> = {}): Stock {
  return readStock(`Fly room/Stocks/${name}.flystock.yaml`, {
    genotype: '+ ; + ; + ; +',
    ...data,
  });
}

/** A stock with nothing missing, so a check only fires on what a test sets. */
function kept(name: string, data: Record<string, unknown> = {}): Stock {
  return stock(name, {
    location: 'Rack B',
    vials: 3,
    flipEvery: 14,
    lastFlipped: '2026-12-01',
    checked: '2026-12-01',
    code: 'AAAA1111',
    role: 'Driver',
    ...data,
  });
}

const input = (over: Partial<CheckInput> = {}): CheckInput => ({
  stocks: [],
  crosses: [],
  lines: [],
  day: '2026-12-04',
  ...over,
});

function line(name: string, source: string, over: Partial<SavedLine> = {}): SavedLine {
  return {
    path: `Fly room/Transgenic lines/${name}.flyline.yaml`,
    name,
    start: '2026-12-01',
    steps: [
      {
        id: 'g1',
        title: 'G1',
        days: 10,
        done: false,
        collections: [{ id: 'c1', group: 'Virgin females', count: '20', source, reason: '' }],
      },
    ],
    ...over,
  };
}

describe('duplicates', () => {
  it('finds one line entered twice under two names', () => {
    const found = duplicates([
      kept('GS-Atpalpha', {
        source: 'Bloomington',
        number: '59948',
        flybase: 'FBst0059948',
        genotype: 'w ; P{Switch2}Atpalpha[GSG3285-1] ; + ; +',
      }),
      kept('Switch2-Atpalpha', {
        source: 'Bloomington',
        number: '59948',
        flybase: 'FBst0059948',
        genotype: 'w ; P{Switch2}Atpalpha[GSG3285-1] ; + ; +',
      }),
    ]);
    // One finding, not three, although number, ID and genotype all match.
    expect(found).toHaveLength(1);
    expect(found[0]?.title).toBe('2 stocks for bloomington 59948');
    expect(found[0]?.where.map((w) => w.name)).toEqual(['GS-Atpalpha', 'Switch2-Atpalpha']);
    expect(found[0]?.fix).toBeNull();
  });

  it('leaves two different lines alone, and ignores empty fields', () => {
    expect(
      duplicates([
        kept('a', { genotype: 'w ; UAS-Tl.10b ; + ; +' }),
        kept('b', { genotype: 'w ; UAS-PGRP-LC.a ; + ; +' }),
        kept('c'),
        kept('d'),
      ]),
    ).toEqual([]);
  });

  it('counts a padded genotype as the same genotype', () => {
    const found = duplicates([
      kept('a', { genotype: 'w ; UAS-Tl.10b' }),
      kept('b', { genotype: 'w;UAS-Tl.10b;+;+' }),
    ]);
    expect(found).toHaveLength(1);
    expect(found[0]?.kind).toBe('duplicateGenotype');
  });
});

describe('namedWithoutRecord', () => {
  const page = {
    path: 'Lab Notes/Fly Lines.md',
    title: 'Fly Lines',
    text: [
      '## Controls',
      '',
      '| Line | Purpose |',
      '| --- | --- |',
      '| **OreR** | Wildtype |',
    ].join('\n'),
  };

  it('finds a line the index names with no stock for it', () => {
    const found = namedWithoutRecord(input({ stocks: [kept('w1118')], pages: [page] }));
    expect(found).toHaveLength(1);
    expect(found[0]?.title).toBe('No stock record for OreR');
    expect(found[0]?.where[0]?.path).toBe('Lab Notes/Fly Lines.md');
  });

  it('finds the stock behind a bracketed aside in the index', () => {
    const page_ = {
      path: 'i.md',
      title: 'Index',
      text: [
        '## Reporters',
        '',
        '| Line | Pathway |',
        '| --- | --- |',
        '| Drs-GFP (Drosomycin-GFP) | Toll |',
      ].join('\n'),
    };
    expect(namedWithoutRecord(input({ stocks: [kept('Drs-GFP')], pages: [page_] }))).toEqual([]);
  });

  it('accepts a stock that goes by that name', () => {
    expect(
      namedWithoutRecord(
        input({ stocks: [kept('w1118', { aka: 'OreR, Oregon-R' })], pages: [page] }),
      ),
    ).toEqual([]);
  });

  it('finds a stock a line plan needs and reports it once for both places', () => {
    const found = namedWithoutRecord(
      input({
        stocks: [],
        lines: [line('Dual responder', '[[BL 58987]] × [[UAS-PGRP-LC.a]]')],
        crosses: [
          {
            path: 'Fly room/Crosses/G1.flycross.yaml',
            name: 'G1',
            mother: '[[BL 58987]]',
            motherGenotype: '',
            father: '',
            fatherGenotype: '',
            setUp: '2026-12-01',
            temperature: 25,
            status: 'Set up',
            done: [],
            parent: '',
            wanted: '',
            purpose: '',
            notes: '',
            code: '',
            lineStep: '',
          },
        ],
      }),
    );
    const bl = found.find((f) => f.title.includes('BL 58987'));
    expect(bl?.where).toHaveLength(2);
    expect(found).toHaveLength(2);
  });

  it('ignores a step already done and a template plan', () => {
    expect(
      namedWithoutRecord(input({ lines: [line('Old', '[[Gone]]', { template: true })] })),
    ).toEqual([]);
    const plan = line('Old', '[[Gone]]');
    const done = { ...plan, steps: plan.steps.map((step) => ({ ...step, done: true })) };
    expect(namedWithoutRecord(input({ lines: [done] }))).toEqual([]);
  });
});

describe('pagesDisagree', () => {
  it('finds a pathway the index gets wrong', () => {
    const found = pagesDisagree(
      input({
        stocks: [kept('UAS-PGRP-LE', { pathway: 'Imd', role: 'Effector' })],
        pages: [
          {
            path: 'Lab Notes/Fly Lines.md',
            title: 'Fly Lines',
            text: [
              '## Reporters / Effectors',
              '',
              '| Line | Pathway | Readout |',
              '| --- | --- | --- |',
              '| **UAS-PGRP-LE** | Toll activator | Overexpressed receptor |',
            ].join('\n'),
          },
        ],
      }),
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.kind).toBe('disagrees');
    expect(found[0]?.detail).toContain('Toll activator');
    expect(found[0]?.detail).toContain('Imd');
    expect(found[0]?.where.map((w) => w.path)).toEqual([
      'Fly room/Stocks/UAS-PGRP-LE.flystock.yaml',
      'Lab Notes/Fly Lines.md',
    ]);
  });

  it('says nothing when the page and the record agree, however they are written', () => {
    expect(
      pagesDisagree(
        input({
          stocks: [kept('daGS', { pathway: 'Toll', induction: 'RU486 200 µg/mL, 24 h' })],
          pages: [
            {
              path: 'i.md',
              title: 'Index',
              text: [
                '## Drivers',
                '',
                '| Line | Pathway | Induction |',
                '| --- | --- | --- |',
                '| daGS | toll | RU486 200 µg/mL, 24 h |',
              ].join('\n'),
            },
          ],
        }),
      ),
    ).toEqual([]);
  });

  it('says nothing when the record has not been filled in', () => {
    expect(
      pagesDisagree(
        input({
          stocks: [kept('daGS')],
          pages: [
            {
              path: 'i.md',
              title: 'Index',
              text: [
                '## Drivers',
                '',
                '| Line | Pathway |',
                '| --- | --- |',
                '| daGS | Toll |',
              ].join('\n'),
            },
          ],
        }),
      ),
    ).toEqual([]);
  });
});

describe('facts that only the notes hold', () => {
  it('asks for the marker a note names', () => {
    const found = factsInProse([
      kept('UAS-Tl.10b', {
        notes: 'P{w[+mC]=UAS-Tl.10b} on the X chromosome. In a y w background.',
      }),
    ]);
    expect(found.map((f) => f.kind)).toEqual(['proseMarks']);
    expect(found[0]?.detail).toContain('w[+mC]');
    expect(found[0]?.severity).toBe('missing');
  });

  it('asks for induction and pathway, and stops once the field is filled', () => {
    const notes = 'GeneSwitch driver, RU486-inducible; signals through the Imd pathway.';
    expect(factsInProse([kept('daGS', { notes })]).map((f) => f.kind)).toEqual([
      'proseInduction',
      'prosePathway',
    ]);
    expect(
      factsInProse([kept('daGS', { notes, induction: 'RU486 200 µg/mL', pathway: 'Imd' })]),
    ).toEqual([]);
  });

  it('finds a fact taken on trust, and a leftover from an import', () => {
    const assumed = assumedFacts([
      kept('daGS', { notes: 'Chromosome assignment assumed to be chr3; verify if needed.' }),
    ]);
    expect(assumed).toHaveLength(1);
    expect(assumed[0]?.detail).toContain('verify if needed');
    expect(assumedFacts([kept('daGS', { notes: 'Assumed chr3.', assumed: 'chromosome' })])).toEqual(
      [],
    );

    const leftover = importLeftovers([
      kept('PGRP-LE-112', {
        notes:
          "PGRP-LE[112] is a null allele. The '|' at the end may indicate a truncated or malformed input string.",
      }),
    ]);
    expect(leftover).toHaveLength(1);
    expect(leftover[0]?.detail).toContain('truncated or malformed input string');
  });
});

describe('numbers', () => {
  it('rejects a number no stock centre could have issued', () => {
    const found = numbersThatCannotBeRight([
      kept('moody-DeltaC17 w', { source: 'Bloomington', number: '602892' }),
    ]);
    expect(found).toHaveLength(1);
    expect(found[0]?.kind).toBe('badNumber');
  });

  it('finds a FlyBase ID that is not this stock', () => {
    const found = numbersThatCannotBeRight([
      kept('a', { source: 'Bloomington', number: '9459', flybase: 'FBst0009457' }),
    ]);
    expect(found[0]?.kind).toBe('flybaseMismatch');
  });

  it('accepts a real pair, and a number from a centre it does not know', () => {
    expect(
      numbersThatCannotBeRight([
        kept('a', { source: 'Bloomington', number: '93769', flybase: 'FBst0093769' }),
        kept('b', { source: 'Veronique Monnier Lab', number: '602892' }),
      ]),
    ).toEqual([]);
  });
});

describe('what the records cannot keep up with', () => {
  it('finds a lost stock a cross still waits on', () => {
    const found = lostButUsed(
      input({
        stocks: [kept('Rel-E20 e-s', { status: 'Dead' })],
        lines: [line('Rel line', '[[Rel-E20 e-s]]')],
      }),
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.severity).toBe('problem');
    expect(found[0]?.where).toHaveLength(2);
  });

  it('asks when a quarantine ends, and notices one that has passed', () => {
    const open = quarantines(input({ stocks: [kept('UAS-Tl.10b', { status: 'Quarantine' })] }));
    expect(open[0]?.title).toContain('no end date');
    const over = quarantines(
      input({
        stocks: [kept('UAS-Tl.10b', { status: 'Quarantine', quarantineUntil: '2026-11-01' })],
      }),
    );
    expect(over[0]?.title).toContain('came out of quarantine');
  });

  it('offers to mark a flip that is two intervals late, from the vial label', () => {
    const found = flipsOverdue(
      input({ stocks: [kept('a', { flipEvery: 14, lastFlipped: '2026-10-01' })] }),
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.detail).toContain('vial label');
    expect(found[0]?.fix).toEqual({
      kind: 'set',
      path: 'Fly room/Stocks/a.flystock.yaml',
      changes: { lastFlipped: '2026-12-04' },
      label: 'Flipped today',
    });
    expect(flipsOverdue(input({ stocks: [kept('a')] }))).toEqual([]);
  });

  it('names what a stand-in could not find, and offers to mark a check', () => {
    const found = checkRecords(
      input({ stocks: [stock('bare', { genotype: 'w ; UAS-Tl.10b ; + ; +', role: 'Effector' })] }),
    );
    const gaps = found.find((f) => f.kind === 'couldNotBeKept');
    expect(gaps?.title).toBe(
      'bare: where it is kept, how many vials there are, how often it is flipped',
    );
    const never = found.find((f) => f.kind === 'neverChecked');
    expect(never?.fix).toMatchObject({ kind: 'set', changes: { checked: '2026-12-04' } });
    expect(found.find((f) => f.kind === 'noLabel')).toBeDefined();
  });

  it('asks again for a record nobody has checked for a long time', () => {
    const found = checkRecords(input({ stocks: [kept('a', { checked: '2026-01-01' })] }));
    const stale = found.find((f) => f.kind === 'stale');
    expect(stale?.severity).toBe('check');
    expect(
      checkRecords(input({ stocks: [kept('a')] })).find((f) => f.kind === 'stale'),
    ).toBeUndefined();
  });

  it('leaves a lost stock out of the upkeep checks', () => {
    const found = checkRecords(input({ stocks: [stock('gone', { status: 'Dead' })] }));
    expect(found).toEqual([]);
  });
});

describe('unmarked transgenes', () => {
  it('asks what a transgene shows, so the scheme designer is not blind', () => {
    const found = unmarkedTransgenes([kept('UAS-Tl.10b', { genotype: 'y w P{UAS-Tl.10b}11' })]);
    expect(found).toHaveLength(1);
    expect(found[0]?.detail).toContain('invisible');
    expect(
      unmarkedTransgenes([kept('a', { genotype: 'y w P{UAS-Tl.10b}11', marks: 'w+mC' })]),
    ).toEqual([]);
  });

  it('says nothing about a line with no transgene', () => {
    expect(
      unmarkedTransgenes([kept('Sco-CyO', { genotype: '+ ; Sco/CyO ; TM3/TM6 ; +' })]),
    ).toEqual([]);
  });
});

describe('checkRecords', () => {
  it('puts the worst first, counts them and finds the ones about a stock', () => {
    const found = checkRecords(
      input({
        stocks: [
          kept('GS-Atpalpha', { source: 'Bloomington', number: '59948' }),
          kept('Switch2-Atpalpha', { source: 'Bloomington', number: '59948' }),
          kept('no-role', { role: '' }),
        ],
      }),
    );
    expect(found[0]?.severity).toBe('problem');
    const counts = countBySeverity(found);
    expect(counts.problem).toBe(1);
    expect(counts.missing).toBe(1);
    expect(forStock(found, 'Fly room/Stocks/GS-Atpalpha.flystock.yaml')).toHaveLength(1);
  });

  it('finds nothing in records that are complete and agree', () => {
    expect(
      checkRecords(
        input({
          stocks: [
            kept('daGS', {
              genotype: '+ ; + ; daGS ; +',
              marks: 'w+mC',
              role: 'Driver',
              pathway: 'Imd',
              induction: 'RU486 200 µg/mL, 24 h',
              source: 'Bloomington',
              number: '12345',
            }),
          ],
          pages: [
            {
              path: 'i.md',
              title: 'Index',
              text: [
                '## Drivers',
                '',
                '| Line | Pathway |',
                '| --- | --- |',
                '| [[daGS]] | Imd |',
              ].join('\n'),
            },
          ],
        }),
      ),
    ).toEqual([]);
  });

  it('finds no label missing when a stock has one', () => {
    expect(withoutLabels([kept('a')])).toEqual([]);
  });
});
