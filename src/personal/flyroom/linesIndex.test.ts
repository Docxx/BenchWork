import {
  hasIndex,
  lineName,
  indexMarkdown,
  onChromosomes,
  readIndexClaims,
  replaceIndex,
  roleOfHeading,
} from './linesIndex';
import { readStock, type Stock } from './records';

function stock(name: string, data: Record<string, unknown> = {}): Stock {
  return readStock(`Fly room/Stocks/${name}.flystock.yaml`, {
    genotype: '+ ; + ; + ; +',
    ...data,
  });
}

describe('onChromosomes', () => {
  it('names the chromosomes a line carries something on', () => {
    expect(onChromosomes('y w P{UAS-Tl.10b}11 ; + ; + ; +')).toBe('X');
    expect(onChromosomes('w ; UAS-Rel.His6 ; l(3)*/TM3 ; +')).toBe('X, 2, 3');
    expect(onChromosomes('+ ; + ; daGS ; +')).toBe('3');
    expect(onChromosomes('+ ; + ; + ; +')).toBe('');
  });
});

describe('roleOfHeading', () => {
  it('reads the headings people write', () => {
    expect(roleOfHeading('Drivers')).toBe('Driver');
    expect(roleOfHeading('## Controls'.replace('## ', ''))).toBe('Control');
    expect(roleOfHeading('Knock-outs')).toBe('Mutant');
    expect(roleOfHeading('Crosses')).toBeNull();
  });

  it('refuses a heading that names two roles at once', () => {
    expect(roleOfHeading('Reporters / Effectors')).toBeNull();
  });
});

describe('indexMarkdown', () => {
  const stocks = [
    stock('daGS', {
      genotype: '+ ; + ; daGS ; +',
      role: 'Driver',
      induction: 'RU486 200-400 µg/mL, 24 h',
      vials: 4,
      location: 'Rack B',
    }),
    stock('Drs-GFP', {
      genotype: 'P{Drs-GFP}1, y w ; + ; + ; +',
      role: 'Reporter',
      pathway: 'Toll',
      readout: 'Systemic GFP',
      vials: 2,
    }),
    stock('Rel-E20 e-s', {
      genotype: 'w ; + ; Rel e ; +',
      status: 'Dead',
      established: '2026-04-20',
    }),
  ];

  it('groups the lines by what they are for, with only the columns each needs', () => {
    const page = indexMarkdown(stocks, '2026-12-04');
    expect(page).toContain('## Drivers');
    expect(page).toContain('| [[daGS]] | + ; + ; daGS ; + | 3 | RU486 200-400 µg/mL, 24 h | 4 |');
    // The drivers table has no pathway column, because no driver has one.
    const drivers = page.slice(page.indexOf('## Drivers'), page.indexOf('## Reporters'));
    expect(drivers).not.toContain('Pathway');
    const reporters = page.slice(page.indexOf('## Reporters'));
    expect(reporters).toContain('| Line | Genotype | On | Pathway | Vials | Where | Readout |');
    expect(reporters).toContain('Systemic GFP');
  });

  it('lists a lost line under Lost rather than dropping it', () => {
    const page = indexMarkdown(stocks, '2026-12-04');
    expect(page).toContain('## Lost');
    expect(page).toContain('| [[Rel-E20 e-s]] | w ; + ; Rel e ; + | 2026-04-20 |');
  });

  it('says when there is nothing yet, and always carries both markers', () => {
    const page = indexMarkdown([], '2026-12-04');
    expect(page).toContain('No stocks yet.');
    expect(hasIndex(page)).toBe(true);
  });

  it('writes an empty cell as a dash, and a pipe in a value as a slash', () => {
    const page = indexMarkdown(
      [stock('a', { role: 'Driver', induction: 'RU486 | 24 h' })],
      '2026-12-04',
    );
    expect(page).toContain('RU486 / 24 h');
    expect(page).toContain('| — |');
  });
});

describe('replaceIndex', () => {
  const built = indexMarkdown([stock('daGS', { role: 'Driver' })], '2026-12-04');

  it('replaces only what is between the markers', () => {
    const page = `${built}\nMy own notes, below the index.\n`;
    const next = replaceIndex(
      page,
      indexMarkdown([stock('elav-GS', { role: 'Driver' })], '2026-12-05'),
    );
    expect(next).toContain('My own notes, below the index.');
    expect(next).toContain('elav-GS');
    expect(next).not.toContain('daGS');
  });

  it('refuses a page with no markers, so nothing hand-written is replaced', () => {
    expect(replaceIndex('# Fly Lines\n\nWritten by hand.\n', built)).toBeNull();
    expect(hasIndex('# Fly Lines\n')).toBe(false);
  });
});

describe('lineName', () => {
  it('takes the bold name, and keeps brackets that are part of a name', () => {
    expect(lineName('**OreR** (Oregon-R)')).toBe('OreR');
    expect(lineName('GeneSwitch-Gal4 (GSG2326)')).toBe('GeneSwitch-Gal4 (GSG2326)');
    expect(lineName('[[daGS]]')).toBe('daGS');
  });
});

describe('readIndexClaims', () => {
  const page = [
    '---',
    'title: Fly Lines',
    '---',
    '',
    '# Fly Lines',
    '',
    '## Drivers',
    '',
    '| Line | Type | Induction | Notes |',
    '|------|------|-----------|-------|',
    '| **daGS** | Pan-neuronal/ubiquitous | RU486 (200–400 µg/mL, 24h) | daughterless-GeneSwitch |',
    '',
    '## Reporters / Effectors',
    '',
    '| Line | Pathway | Readout |',
    '|------|---------|---------|',
    '| **Drs-GFP** (Drosomycin-GFP) | Toll | Systemic GFP fluorescence |',
    '| **UAS-PGRP-LE** | Toll activator | Overexpressed immune receptor |',
    '',
    '## Controls',
    '',
    '| Line | Purpose |',
    '|------|---------|',
    '| **OreR** (Oregon-R) | Wildtype reference, no transgenes |',
    '',
    '## Crosses',
    '',
    '- [[Immunofly Project]] — daGS × UAS-PGRP-LE; Drs-GFP',
  ].join('\n');

  it('reads a hand-written index, understanding its own columns', () => {
    const found = readIndexClaims(page);
    expect(found.map((c) => c.line)).toEqual(['daGS', 'Drs-GFP', 'UAS-PGRP-LE', 'OreR']);
    expect(found[0]).toMatchObject({
      role: 'Driver',
      induction: 'RU486 (200–400 µg/mL, 24h)',
    });
    expect(found[1]).toMatchObject({ pathway: ['Toll'], readout: 'Systemic GFP fluorescence' });
    // A heading naming two roles claims neither.
    expect(found[2]?.role).toBeNull();
    expect(found[3]?.role).toBe('Control');
  });

  it('leaves a bullet list and a table that is not about lines alone', () => {
    expect(readIndexClaims(page).some((c) => c.line.includes('Immunofly'))).toBe(false);
    const other = [
      '## Timings',
      '',
      '| Temperature | Move parents |',
      '| --- | --- |',
      '| 18 °C | day 6 |',
    ].join('\n');
    expect(readIndexClaims(other)).toEqual([]);
  });

  it('reads back what it wrote', () => {
    const built = indexMarkdown(
      [stock('daGS', { role: 'Driver', pathway: 'Imd', induction: 'RU486 200 µg/mL' })],
      '2026-12-04',
    );
    expect(readIndexClaims(built)).toEqual([
      { line: 'daGS', role: 'Driver', pathway: ['Imd'], induction: 'RU486 200 µg/mL', readout: '' },
    ]);
  });
});
