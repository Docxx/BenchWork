# Experiment notes

Experiment records stay hand-written Markdown. This is a light convention
over them, not a module and not a form: a set of frontmatter keys the app
reads, so that the things a note mentions in passing have one place to live.

The point is the link to the flies. Without it, which line produced the flies
in an experiment lives only in the prose, in the file name, or in your head,
so the same fact sits in two places and the two drift apart. With it, a stock
and the experiments that used it find each other.

Nothing is required. A note with none of these keys is still a note, opens
the same in any editor, and is still read as a record if it carries a table
of groups. Nothing is checked as you write; the check runs when you ask.

## The keys

```yaml
---
title: W-O 02-03-2026 Fluorescence Results
type: experiment
date: 2026-03-02
assay: Fluorescence
status: Done
lines: ['[[daGS]]', '[[UAS-PGRP-LE]]', '[[Drs-GFP]]']
cross: '[[daGS x PGRP-LE 09-02-2026]]'
genotype: daGS>UAS-PGRP-LE; Drs-GFP
inducer: RU486
dose: 400 µg/ml
vehicle: 4% EtOH
induced: 6 h
sex: male
age: 5 d
n: 15
plan: '[[Immunofly Experimental Plan]]'
project: '[[Immunofly]]'
data: Immunofly/06_Fluorescence
tags: [Immunofly, lab-note]
---
```

| Key               | What it is                                                                                                                                                                                                  |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `type`            | `experiment` makes the note a record, whatever else is in it.                                                                                                                                               |
| `date`            | `YYYY-MM-DD`. Read from the note or its title when the key is missing.                                                                                                                                      |
| `assay`           | One assay or several: Fluorescence, qPCR, DAM, Climbing, Longevity, VBFP, Locomotion, Dissection, Injection, Survival. Other spellings are read as these, so VBFD and "value based feeding" both mean VBFP. |
| `status`          | Planned, Running, Done, Analysed or Abandoned.                                                                                                                                                              |
| `lines`           | The stocks or line plans the flies came from, as `[[links]]`.                                                                                                                                               |
| `cross`           | The cross that produced them, as a `[[link]]` to a cross record.                                                                                                                                            |
| `genotype`        | As you write it. `daGS>UAS-PGRP-LE; Drs-GFP`, `daGS::PGRP-LE;Drs-GFP` and `daGS;PGRP-LE. Drs-GFP` are all read as the same flies.                                                                           |
| `inducer`         | What was fed, such as RU486.                                                                                                                                                                                |
| `dose`            | As written: `400 µg/ml`, `400ug/mL` or `200 µM`.                                                                                                                                                            |
| `vehicle`         | What the inducer was dissolved in, such as `4% EtOH`.                                                                                                                                                       |
| `induced`         | How long after induction the readout was taken.                                                                                                                                                             |
| `sex`, `age`, `n` | The flies, their age at the readout, and how many.                                                                                                                                                          |
| `plan`, `project` | The plan this run belongs to, and the project.                                                                                                                                                              |
| `data`            | Where the result files sit: a folder, a path or a link.                                                                                                                                                     |

## Groups in the note

A dated lab note usually records several groups at once, in a table. That
table is read as the record, with no keys needed:

```markdown
| Experiment   | Genotype of flies     | Treatment       | No of flies |
| ------------ | --------------------- | --------------- | ----------- |
| VBFP         | daGS;PGRP-LE. Drs-GFP | Ethanol control | 8           |
| VBFP         | daGS;PGRP-LE. Drs-GFP | 400µg/ml RU486  | 8           |
| Fluorescence | daGS only             | 400µg/ml RU486  | 8           |
```

The columns are matched by their headings, in any order, and the header row
need not be the first row of the table. Genotype and treatment are the two
that matter; a column counting the flies is what tells the app the table is
a day's work rather than an index of lines.

A treatment that names a control, a vehicle, a diluent or ethanol on its own
is read as the control group.

## Doses

A dose is kept exactly as written and also worked out in µg/ml, so that
doses written two ways can be compared at all. RU486 has a molar mass of
429.6, so 200 µM is about 86 µg/ml. A dose in µM with nothing naming the
inducer cannot be converted, and the check says so rather than guessing.

## The check

The check runs when you ask for it, from the Experiment check tab beside a
page, or from the commands "Check this experiment note" and "Fill in this
experiment note". It never runs while you write.

It reports two kinds of thing:

- **Problems**: a `[[link]]` that points at nothing, a date not written
  `YYYY-MM-DD`, an assay it does not know, a dose that cannot be compared,
  doses in one note written in units that do not compare, a note where every
  group was induced and none was a control, and a `genotype` key that is not
  one of the genotypes in the note.
- **Missing**: no date, no assay, no fly line linked, nothing saying what was
  fed or what it was dissolved in, and, once the work is Done, nowhere saying
  where the result files are.

Beside the findings it lists the keys it can fill in from what the note
already says: the date in the title, the assay in the table's own column, the
dose and the flies counted in the table, the diluent named in the prose, and
the stocks whose names the genotypes carry. One tap writes them. Keys that
are already set are never touched, and the text of the note is never changed.

## What stays yours

Genotypes and plans are yours. The check reads and reports; filling in keys
happens only when you ask for it, and only into keys that were empty.
Templates and pages tagged `index` are left out, because they are notes
about experiments rather than records of one.
