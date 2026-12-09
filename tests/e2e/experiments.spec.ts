import { expect, test } from '@playwright/test';

/**
 * The experiment check beside a lab note: it reads the note's own table,
 * says what is missing, and fills in the keys when asked. No note is
 * changed until the button is pressed.
 */

const NOTE = [
  '---',
  'title: W-O 09-02-2026 Experiments',
  'date: 2026-02-09',
  'tags: [Immunofly, lab-note]',
  '---',
  '',
  '## Work Done',
  '',
  '|              |                       |                 |             |',
  '| ------------ | --------------------- | --------------- | ----------- |',
  '| Experiment   | Genotype of flies     | Treatment       | No of flies |',
  '| VBFP         | daGS;PGRP-LE. Drs-GFP | Ethanol control | 8           |',
  '| VBFP         | daGS;PGRP-LE. Drs-GFP | 400µg/ml RU486  | 8           |',
  '',
].join('\n');

const STOCK = ['genotype: w; daGS/CyO', 'status: Healthy', ''].join('\n');

test('checks a lab note, then fills in its keys from what the note already says', async ({
  page,
}) => {
  await page.goto('/');
  await page.evaluate(
    ({ note, stock }) => {
      const memory = window.__benchworkMemory;
      if (!memory) throw new Error('Run Playwright with VITE_PLATFORM=memory');
      memory.addFolder('C:/Vault', {
        '.benchwork/config.json': '{"version":1,"modules":{"flyroom":{"enabled":true}}}',
        'Fly room/Stocks/daGS.flystock.yaml': stock,
        'Lab/W-O 09-02-2026 Experiments.md': note,
      });
      memory.queuePick('C:/Vault');
    },
    { note: NOTE, stock: STOCK },
  );
  await page.getByRole('button', { name: 'Open vault' }).click();
  const tree = page.getByRole('tree', { name: 'Notebooks' });
  await tree.getByRole('treeitem', { name: 'Lab' }).click();
  await tree.getByRole('treeitem', { name: 'W-O 09-02-2026 Experiments' }).click();

  await page.getByRole('tab', { name: 'Experiment check' }).click();
  const side = page.locator('.fly-experiment-check');

  // The groups come out of the table with no keys written at all.
  await expect(
    side.getByText('daGS;PGRP-LE. Drs-GFP on Ethanol control, 8 flies (control)'),
  ).toBeVisible();
  // And the note is told what it is missing.
  await expect(side.getByText(/No fly line linked/)).toBeVisible();

  // What it offers to fill in, read from the note itself.
  await expect(
    side.getByText(/the assay the note is about|the assays the note covers/),
  ).toBeVisible();
  await expect(side.getByText('[[daGS]]')).toBeVisible();

  const fill = side.getByRole('button', { name: /^Fill in \d+$/ });
  await fill.click();

  // The keys are in the note, and the gap it reported is gone.
  await expect(side.getByText(/No fly line linked/)).toHaveCount(0);
  const saved = await page.evaluate(
    () => window.__benchworkMemory?.snapshot()['Lab/W-O 09-02-2026 Experiments.md'] ?? '',
  );
  expect(saved).toContain('type: fly-experiment');
  expect(saved).toContain('[[daGS]]');
  expect(saved).toContain('inducer: RU486');
  // The text of the note is untouched.
  expect(saved).toContain(
    '| VBFP         | daGS;PGRP-LE. Drs-GFP | Ethanol control | 8           |',
  );
});
