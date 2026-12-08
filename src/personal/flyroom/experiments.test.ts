import { describe, expect, it } from 'vitest';
import {
  assayOf,
  assaysIn,
  genotypeKey,
  isControl,
  linkName,
  parseDays,
  parseDose,
  parseHours,
  parseSex,
  readExperiment,
  readGroups,
} from './experiments';
import {
  checkExperiment,
  doseAgrees,
  matchLines,
  suggestions,
  type World,
} from './experimentCheck';
import { isAbout, isRecord } from './experimentWork';

/**
 * The notes these tests use are the shapes actually in the research vault:
 * a Work Done table with a blank header row above the real one, doses
 * written four ways, and genotypes written with `>`, `::`, `;` and `.`.
 */

const WORK_DONE = `---
title: W-O 09-02-2026 Experiments
date: 2026-02-09
tags: [Immunofly, lab-note, Behaviour]
---

## Work Done

|              |                       |                 |             |            |
| ------------ | --------------------- | --------------- | ----------- | ---------- |
| Experiment   | Genotype of flies     | Treatment       | No of flies | Date Done  |
| VBFP         | daGS;PGRP-LE. Drs-GFP | Ethanol control | 8           | 11/02/2026 |
| VBFP         | daGS only             | Ethanol control | 8           |            |
| VBFP         | daGS;PGRP-LE. Drs-GFP | 400µg/ml RU486  | 8           |            |
| Fluorescence | daGS;PGRP-LE. Drs-GFP | 200µg/ml RU486  | 5           |            |
`;

const BODY = WORK_DONE.replace(/^---\n[\s\S]*?\n---\n/, '');

const RU486_PREP = `## Work Done
RU486 Prepared and the flies placed on the food:

| No of Flies | Genotype              | Treatment                                  |
| ----------- | --------------------- | ------------------------------------------ |
| 20 males    | daGS::PGRP-LE;Drs-GFP | RU486 400ug/mL with 4% EtoH concentration  |
| 18 males    | daGS::PGRP-LE;Drs-GFP | EtoH at 4% concentration (diluent control) |
`;

const world = (): World => ({
  stocks: [
    { name: 'daGS', genotype: 'w; daGS/CyO', path: 'Fly room/Stocks/daGS.flystock.yaml' },
    {
      name: 'UAS-PGRP-LE',
      genotype: 'w1118; UAS-PGRP-LE',
      path: 'Fly room/Stocks/UAS-PGRP-LE.flystock.yaml',
    },
    { name: 'Drs-GFP', genotype: 'Drs-GFP, y w', path: 'Fly room/Stocks/Drs-GFP.flystock.yaml' },
    { name: 'w1118', genotype: 'w1118', path: 'Fly room/Stocks/w1118.flystock.yaml' },
  ],
  lines: [
    {
      name: 'UAS-Tl.10b ; UAS-PGRP-LC.a',
      path: 'Fly room/Transgenic lines/UAS-Tl.10b ; UAS-PGRP-LC.a.flyline.yaml',
    },
  ],
  crosses: [
    {
      name: 'daGS x PGRP-LE',
      path: 'Fly room/Crosses/daGS x PGRP-LE.flycross.yaml',
      motherGenotype: 'daGS',
      fatherGenotype: 'UAS-PGRP-LE',
    },
  ],
  pages: [{ title: 'Immunofly', path: 'Lab Notes/Immunofly Project.md' }],
});

describe('doses, as the notes write them', () => {
  it('reads every spelling of a dose per volume', () => {
    expect(parseDose('400µg/ml RU486')?.perMl).toBe(400);
    expect(parseDose('RU486 400ug/mL with 4% EtoH')?.perMl).toBe(400);
    expect(parseDose('200 µg/mL RU486')?.perMl).toBe(200);
    expect(parseDose('20 mg/ml ethanolic stock')?.perMl).toBe(20000);
  });

  it('turns a molar dose into µg/ml using the inducer', () => {
    const dose = parseDose('200 µM RU486', 'RU486');
    expect(dose?.unit).toBe('µM');
    // 200 µM x 429.6 g/mol is about 86 µg/ml, as the plan says.
    expect(dose?.perMl).toBeCloseTo(85.92, 2);
  });

  it('names the inducer from the text when the key does not', () => {
    expect(parseDose('200 µM RU486')?.perMl).toBeCloseTo(85.92, 2);
  });

  it('leaves a molar dose uncomparable when nothing names what was fed', () => {
    expect(parseDose('200 µM')?.perMl).toBeNull();
  });

  it('keeps what was written', () => {
    expect(parseDose('RU486 400ug/mL')?.text).toBe('400ug/mL');
  });

  it('reads no dose out of prose with no number and unit', () => {
    expect(parseDose('fed on normal medium')).toBeNull();
  });

  it('sees that the plan dose and the bench dose are not the same', () => {
    // The plan asks for 200 µM, about 86 µg/ml; the bench fed 400 µg/ml.
    expect(doseAgrees('200 µM', '400 µg/ml', 'RU486')).toBe(false);
    expect(doseAgrees('200 µM', '86 µg/ml', 'RU486')).toBe(true);
  });
});

describe('the vocabulary', () => {
  it('reads an assay written any of its usual ways', () => {
    expect(assayOf('VBFP')).toBe('VBFP');
    expect(assayOf('VBFD')).toBe('VBFP');
    expect(assayOf('Value Based Feeding Decision')).toBe('VBFP');
    expect(assayOf('DAM (Sleep)')).toBe('DAM');
    expect(assayOf('qPCR')).toBe('qPCR');
    expect(assayOf('negative geotaxis')).toBe('Climbing');
    expect(assayOf('Fluorescence')).toBe('Fluorescence');
  });

  it('says so when a word is not an assay it knows', () => {
    expect(assayOf('T-maze elevator')).toBeNull();
    expect(assayOf('')).toBeNull();
  });

  it('finds the assays a note is about', () => {
    expect(assaysIn(BODY)).toEqual(['Fluorescence', 'VBFP']);
  });

  it('tells a control apart from a dose', () => {
    expect(isControl('Ethanol control')).toBe(true);
    expect(isControl('EtoH at 4% concentration (diluent control)')).toBe(true);
    expect(isControl('uninduced')).toBe(true);
    expect(isControl('RU486 400ug/mL with 4% EtoH concentration')).toBe(false);
    expect(isControl('400µg/ml RU486')).toBe(false);
  });

  it('reads sex, age and timing from the words used', () => {
    expect(parseSex('20 males')).toBe('male');
    expect(parseSex('virgin females')).toBe('female');
    expect(parseSex('5 day old flies')).toBe('');
    expect(parseDays('5 days')).toBe(5);
    expect(parseDays('day 21')).toBe(21);
    expect(parseHours('6 hours post-induction')).toBe(6);
    expect(parseHours('24h')).toBe(24);
    expect(parseHours('3 days')).toBe(72);
  });
});

describe('genotypes written four ways', () => {
  it('levels out the ways a cross is written', () => {
    const one = genotypeKey('daGS>UAS-PGRP-LE; Drs-GFP');
    expect(genotypeKey('daGS::PGRP-LE;Drs-GFP')).toBe(one);
    expect(genotypeKey('daGS;PGRP-LE. Drs-GFP')).toBe(one);
    expect(genotypeKey('daGS x UAS-PGRP-LE ; Drs-GFP')).toBe(one);
  });

  it('keeps different genotypes apart', () => {
    expect(genotypeKey('daGS only')).not.toBe(genotypeKey('daGS;PGRP-LE. Drs-GFP'));
    expect(genotypeKey('elav-GS > UAS-Tl.10b')).not.toBe(genotypeKey('daGS > UAS-Tl.10b'));
  });

  it('reads the name out of a link', () => {
    expect(linkName('[[daGS]]')).toBe('daGS');
    expect(linkName('[[Lab Notes/Immunofly Project|Immunofly]]')).toBe('Immunofly Project');
    expect(linkName('daGS')).toBe('daGS');
  });
});

describe('the Work Done table', () => {
  it('reads the groups under a blank header row', () => {
    const groups = readGroups(BODY);
    expect(groups).toHaveLength(4);
    expect(groups[0]).toMatchObject({
      genotype: 'daGS;PGRP-LE. Drs-GFP',
      treatment: 'Ethanol control',
      n: 8,
      control: true,
    });
    expect(groups[2]?.dose?.perMl).toBe(400);
    expect(groups[2]?.control).toBe(false);
  });

  it('reads a table whose flies column holds words', () => {
    const groups = readGroups(RU486_PREP);
    expect(groups).toHaveLength(2);
    expect(groups[0]?.genotype).toBe('daGS::PGRP-LE;Drs-GFP');
    expect(groups[0]?.dose?.perMl).toBe(400);
    expect(groups[1]?.control).toBe(true);
  });

  it('ignores a table that is not about flies', () => {
    const other = ['| Module | Buzzz vs |', '| --- | --- |', '| Sleep | SCAMP |'].join('\n');
    expect(readGroups(other)).toEqual([]);
  });

  it('counts a dated lab note with a groups table as a record', () => {
    expect(isRecord('', BODY)).toBe(true);
    expect(isRecord('experiment', '# Nothing here yet')).toBe(true);
    expect(isRecord('fly-experiment', '# Nothing here yet')).toBe(true);
    expect(isRecord('', '# Just prose about the day')).toBe(false);
  });

  it('leaves an index of fly lines alone, because it counts no flies', () => {
    // The shape of Fly Lines.md: a table of lines, not of groups.
    const index = [
      '| Line | Type | Induction | Notes |',
      '| --- | --- | --- | --- |',
      '| **daGS** | Pan-neuronal | RU486 (200-400 µg/mL, 24h) | daughterless-GeneSwitch |',
    ].join('\n');
    expect(isRecord('', index)).toBe(false);
  });

  it('leaves templates and index pages out', () => {
    expect(isAbout('templates/Experiment.md', {})).toBe(true);
    expect(isAbout('Lab Notes/Fly Lines.md', { tags: ['#index'] })).toBe(true);
    expect(isAbout('Lab Notes/2026-02-09.md', { tags: ['Immunofly'] })).toBe(false);
  });
});

describe('reading an experiment', () => {
  it('reads a lab note with no experiment keys at all', () => {
    const exp = readExperiment(
      'Lab Notes/W-O 09-02-2026 Experiments.md',
      {
        title: 'W-O 09-02-2026 Experiments',
        date: '2026-02-09',
        tags: ['Immunofly', 'lab-note'],
      },
      BODY,
    );
    expect(exp.date).toBe('2026-02-09');
    expect(exp.groups).toHaveLength(4);
    expect(exp.n).toBe(29);
    expect(exp.inducer).toBe('RU486');
    // The dose the note is about is the highest one fed.
    expect(exp.dose?.perMl).toBe(400);
    expect(exp.tags).toContain('Immunofly');
  });

  it('takes the keys over the note where both say something', () => {
    const exp = readExperiment(
      'Experiments/Fluorescence.md',
      {
        date: '2026-03-02',
        assay: 'Fluorescence',
        inducer: 'RU486',
        dose: '200 µM',
        n: 15,
        sex: 'males',
        induced: '6 h',
        age: '5 days',
      },
      BODY,
    );
    expect(exp.assays).toEqual(['Fluorescence']);
    expect(exp.dose?.unit).toBe('µM');
    expect(exp.dose?.perMl).toBeCloseTo(85.92, 2);
    expect(exp.n).toBe(15);
    expect(exp.sex).toBe('male');
    expect(exp.inducedFor).toBe(6);
    expect(exp.age).toBe(5);
  });

  it('falls back to the date in the title', () => {
    const exp = readExperiment('Lab Notes/19-11-2024.md', {}, 'no date in here');
    expect(exp.date).toBe('2024-11-19');
  });

  it('reads the tags he writes with a hash', () => {
    const exp = readExperiment('a.md', { tags: ['#Immunofly', '#lab-note'] }, '');
    expect(exp.tags).toEqual(['Immunofly', 'lab-note']);
  });

  it('reads lines written as one string, a list or links', () => {
    const asLinks = readExperiment('a.md', { lines: '[[daGS]] [[Drs-GFP]]' }, '');
    expect(asLinks.lines).toEqual(['[[daGS]]', '[[Drs-GFP]]']);
    const asList = readExperiment('a.md', { lines: ['[[daGS]]'] }, '');
    expect(asList.lines).toEqual(['[[daGS]]']);
    const asWords = readExperiment('a.md', { line: 'daGS, Drs-GFP' }, '');
    expect(asWords.lines).toEqual(['daGS', 'Drs-GFP']);
  });

  it('gives one genotype when every group is the same flies', () => {
    const exp = readExperiment('a.md', {}, RU486_PREP);
    expect(exp.genotype).toBe('daGS::PGRP-LE;Drs-GFP');
  });
});

describe('matching a genotype to the stocks', () => {
  it('finds the stocks a written cross names', () => {
    const found = matchLines(world(), 'daGS>UAS-PGRP-LE; Drs-GFP').map((f) => f.name);
    expect(found.sort()).toEqual(['Drs-GFP', 'UAS-PGRP-LE', 'daGS']);
  });

  it('does not offer a stock the genotype does not name', () => {
    const found = matchLines(world(), 'daGS only').map((f) => f.name);
    expect(found).toEqual(['daGS']);
  });

  it('matches a line plan by its name', () => {
    const found = matchLines(world(), 'UAS-Tl.10b ; UAS-PGRP-LC.a').map((f) => f.name);
    expect(found).toContain('UAS-Tl.10b ; UAS-PGRP-LC.a');
  });

  it('finds nothing for an empty genotype', () => {
    expect(matchLines(world(), '')).toEqual([]);
  });
});

describe('the check', () => {
  const findings = (properties: Record<string, unknown>, body = '') =>
    checkExperiment(readExperiment('Experiments/a.md', properties, body), world());
  const keys = (properties: Record<string, unknown>, body = '') =>
    findings(properties, body).map((f) => f.key);

  it('says when no fly line is linked', () => {
    expect(keys({ date: '2026-03-02', assay: 'qPCR' })).toContain('lines');
  });

  it('is quiet once the line is linked', () => {
    expect(keys({ date: '2026-03-02', assay: 'qPCR', lines: ['[[daGS]]'] })).not.toContain('lines');
  });

  it('catches a link that points at nothing', () => {
    const found = findings({ lines: ['[[daGS]]', '[[UAS-Nothing]]'] });
    const broken = found.find((f) => f.key === 'lines' && f.severity === 'problem');
    expect(broken?.text).toContain('UAS-Nothing');
  });

  it('accepts a link to a cross, a line plan or a page', () => {
    expect(keys({ cross: '[[daGS x PGRP-LE]]', project: '[[Immunofly]]' })).not.toContain('cross');
    expect(keys({ lines: ['[[UAS-Tl.10b ; UAS-PGRP-LC.a]]'] })).not.toContain('lines');
  });

  it('says when a dose cannot be compared', () => {
    const found = findings({ dose: '200 µM' });
    expect(found.some((f) => f.key === 'dose' && f.severity === 'problem')).toBe(true);
  });

  it('says when one note mixes units', () => {
    // The key says µM while the table says µg/ml.
    const found = findings({ dose: '200 µM', inducer: 'RU486' }, BODY);
    expect(found.some((f) => f.text.includes('do not compare'))).toBe(true);
  });

  it('says when every group was induced', () => {
    const noControl = [
      '| Genotype | Treatment | No of flies |',
      '| --- | --- | --- |',
      '| daGS>PGRP-LE | 400 µg/ml RU486 | 10 |',
      '| daGS only | 200 µg/ml RU486 | 10 |',
    ].join('\n');
    expect(keys({ date: '2026-03-02' }, noControl)).toContain('groups');
  });

  it('is quiet about controls once one is there', () => {
    expect(keys({ date: '2026-03-02' }, BODY)).not.toContain('groups');
  });

  it('asks where the result files are only once the work is done', () => {
    expect(keys({ date: '2026-03-02', status: 'Planned' })).not.toContain('data');
    expect(keys({ date: '2026-03-02', status: 'Done' })).toContain('data');
  });

  it('catches an assay it does not know', () => {
    const found = findings({ assay: 'T-maze elevator' });
    expect(found.some((f) => f.key === 'assay' && f.severity === 'problem')).toBe(true);
  });

  it('catches a genotype key that disagrees with the note', () => {
    const found = findings({ genotype: 'elav-GS > UAS-Tl.10b' }, BODY);
    expect(found.some((f) => f.key === 'genotype')).toBe(true);
  });

  it('puts problems before gaps', () => {
    const found = findings({ assay: 'T-maze elevator' });
    expect(found[0]?.severity).toBe('problem');
  });

  it('finds nothing to fix in a note with its keys filled in', () => {
    const found = findings(
      {
        date: '2026-03-02',
        assay: 'Fluorescence',
        status: 'Done',
        lines: ['[[daGS]]', '[[UAS-PGRP-LE]]'],
        genotype: 'daGS;PGRP-LE. Drs-GFP',
        inducer: 'RU486',
        dose: '400 µg/ml',
        vehicle: '4% EtOH',
        n: 29,
        data: 'Immunofly/06_Fluorescence',
      },
      BODY,
    );
    expect(found).toEqual([]);
  });
});

describe('what the app can fill in', () => {
  const offers = (properties: Record<string, unknown>, body: string) =>
    suggestions(readExperiment('Lab Notes/a.md', properties, body), world(), properties, body);

  it('reads the whole lot out of a note with only a date and tags', () => {
    const properties = { date: '2026-02-09', tags: ['Immunofly'] };
    const found = new Map(offers(properties, BODY).map((o) => [o.key, o.value]));
    expect(found.get('type')).toBe('fly-experiment');
    expect(found.get('assay')).toEqual(['VBFP', 'Fluorescence']);
    expect(found.get('inducer')).toBe('RU486');
    expect(found.get('dose')).toBe('400µg/ml');
    expect(found.get('n')).toBe(29);
    expect(found.get('lines')).toEqual(['[[daGS]]', '[[UAS-PGRP-LE]]', '[[Drs-GFP]]']);
  });

  it('reads the vehicle however the note writes it', () => {
    const found = new Map(offers({}, RU486_PREP).map((o) => [o.key, o.value]));
    expect(found.get('vehicle')).toBe('4% EtOH');
    expect(found.get('sex')).toBe('male');
  });

  it('never touches a key that is already set', () => {
    const properties = { date: '2026-02-09', assay: 'qPCR', inducer: 'RU486', n: 12 };
    const keys = offers(properties, BODY).map((o) => o.key);
    expect(keys).not.toContain('assay');
    expect(keys).not.toContain('inducer');
    expect(keys).not.toContain('n');
    expect(keys).not.toContain('date');
  });

  it("takes the assay from the table's own Experiment column", () => {
    const found = new Map(offers({}, BODY).map((o) => [o.key, o.value]));
    expect(found.get('assay')).toEqual(['VBFP', 'Fluorescence']);
  });

  it('says where each value came from', () => {
    for (const offer of offers({}, BODY)) expect(offer.because).not.toBe('');
  });

  it('offers nothing it cannot read', () => {
    const keys = offers({}, '# A day with no table and no dose').map((o) => o.key);
    expect(keys).toEqual(['type']);
  });
});
