import { expect, test, type Page } from '@playwright/test';

/**
 * Fly room, a personal module (built in with VITE_PERSONAL=1): stocks
 * imported from a CSV, the cross planner's progeny, and a cross set up and
 * ticked off on its timetable.
 */

const CSV = [
  'Genotype,X,Chromosome 2,Chromosome 3,Chromosome 4,Source,Source Serial,Date Added,Status',
  'Sco/CyO; TM3/TM6,+,Sco / CyO,TM3 / TM6,+,Unknown,N/A,03/08/2026,Healthy',
  'elav-Gal4; tub-Gal80ts,+,+,elav-Gal4 tub-Gal80ts,+,Amber,N/A,31/07/2026,Healthy',
  'Myd88[KO]/CyO,w,Myd88[KO] / CyO,+,+,Bloomington,12345,31/07/2026,Quarantine',
].join('\n');

async function file(page: Page, path: string): Promise<string | null> {
  return page.evaluate((p) => window.__benchworkMemory?.snapshot()[p] ?? null, path);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    const memory = window.__benchworkMemory;
    if (!memory) throw new Error('Run Playwright with VITE_PLATFORM=memory');
    memory.addFolder('C:/Lab', {
      '.benchwork/config.json': JSON.stringify({
        version: 1,
        modules: { flyroom: { enabled: true } },
      }),
    });
    memory.queuePick('C:/Lab');
  });
  await page.getByRole('button', { name: 'Open vault' }).click();
  await page.getByRole('button', { name: 'Fly room', exact: true }).first().click();
});

test('imports stocks, plans a cross, and tracks it', async ({ page }) => {
  const view = page.locator('.fly-view');
  await view.getByLabel('CSV file of stocks').setInputFiles({
    name: 'stocks.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(CSV),
  });
  await expect(view.getByRole('status')).toHaveText('3 stocks added.');
  await expect(view.getByRole('button', { name: 'Myd88-KO-CyO' })).toBeVisible();
  expect(await file(page, 'Fly room/Stocks/Myd88-KO-CyO.flystock.yaml')).toContain(
    'status: Quarantine',
  );

  // From a stock to the planner, as virgins.
  await view.getByRole('button', { name: 'Sco-CyO; TM3-TM6' }).click();
  await view.getByRole('button', { name: 'Cross as virgins' }).click();
  await view.getByLabel('Males stock', { exact: true }).selectOption('elav-Gal4; tub-Gal80ts');
  const progeny = view.getByRole('table', { name: 'Progeny' });
  await expect(progeny.getByRole('row')).toHaveCount(9);
  await expect(progeny).toContainText('Cy, Sb; not Hu, Sco');
  await expect(progeny).toContainText('12.5%');

  // A balanced stock crossed to itself: CyO/CyO does not survive, and the
  // homozygous knock-outs, free of the balancer, are marked.
  await view.getByLabel('Virgin females stock').selectOption('Myd88-KO-CyO');
  await view.getByLabel('Males stock', { exact: true }).selectOption('Myd88-KO-CyO');
  await expect(view.getByText(/kinds do not survive/)).toBeVisible();
  await expect(progeny.locator('.fly-tag')).toHaveCount(2);

  await view.getByRole('button', { name: 'Set up this cross' }).click();
  const editor = view.getByRole('region', { name: /^Cross / });
  await expect(editor.getByRole('list', { name: 'Timetable' }).getByRole('listitem')).toHaveCount(
    4,
  );
  await editor.getByRole('checkbox').first().check();
  await expect
    .poll(() => file(page, 'Fly room/Crosses/Myd88-KO-CyO × Myd88-KO-CyO.flycross.yaml'))
    .toContain('- flip');
});

test('tags filter stocks, status changes from the list, and the views change', async ({ page }) => {
  const view = page.locator('.fly-view');
  await view.getByLabel('CSV file of stocks').setInputFiles({
    name: 'stocks.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(CSV),
  });
  await expect(view.getByRole('status')).toHaveText('3 stocks added.');

  // Status straight from the list.
  await view.getByLabel('Status of Myd88-KO-CyO').selectOption('Dead');
  await expect
    .poll(() => file(page, 'Fly room/Stocks/Myd88-KO-CyO.flystock.yaml'))
    .toContain('status: Dead');

  // A dead stock leaves the list for the archive, file and all kept.
  const list = view.getByRole('table', { name: 'Stocks', exact: true });
  await expect(list.getByRole('button', { name: 'Myd88-KO-CyO' })).toHaveCount(0);
  await expect(view.locator('.fly-table').first().locator('tbody tr')).toHaveCount(2);
  await view.getByRole('button', { name: 'Archive (1)' }).click();
  const archive = view.getByRole('table', { name: 'Archived stocks' });
  await expect(archive.getByRole('button', { name: 'Myd88-KO-CyO' })).toBeVisible();
  // Brought back by giving it a status again.
  await archive.getByLabel('Status of Myd88-KO-CyO').selectOption('Quarantine');
  await expect(list.getByRole('button', { name: 'Myd88-KO-CyO' })).toBeVisible();
  await expect(view.getByRole('region', { name: 'Archive' })).toHaveCount(0);

  // A tag, then the list filtered by it.
  await view.getByRole('button', { name: 'Myd88-KO-CyO' }).click();
  const editor = view.getByRole('region', { name: 'Stock Myd88-KO-CyO' });
  // A stock opens as a card to read; Edit shows the fields.
  await expect(editor.getByLabel('Tags')).toHaveCount(0);
  await expect(editor.getByRole('link', { name: 'Bloomington 12345' })).toBeVisible();
  await expect(editor.getByRole('link', { name: 'Myd88[KO]' })).toBeVisible();
  await editor.getByRole('button', { name: 'Edit', exact: true }).click();
  await editor.getByLabel('Tags').fill('Immunity, Toll');
  await editor.getByLabel('Tags').press('Enter');
  await expect(editor.getByText('Bloomington 12345 on FlyBase')).toBeVisible();
  await expect(editor.getByRole('button', { name: 'Myd88[KO]' })).toBeVisible();
  await editor.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(editor.getByText('Immunity, Toll')).toBeVisible();
  await view
    .getByRole('group', { name: 'Show stocks tagged' })
    .getByRole('button', { name: 'Immunity' })
    .click();
  await expect(view.locator('.fly-table tbody tr')).toHaveCount(1);

  // Genotypes on one line, and progeny as cards.
  await view.getByLabel('Genotypes', { exact: true }).selectOption('line');
  await expect(view.locator('.genotype.line').first()).toBeVisible();
  await view.getByRole('tab', { name: 'Cross planner' }).click();
  await view.getByLabel('Virgin females stock').selectOption('Sco-CyO; TM3-TM6');
  await view.getByLabel('Males stock', { exact: true }).selectOption('elav-Gal4; tub-Gal80ts');
  await view.getByRole('tab', { name: 'Cards' }).click();
  await expect(view.getByRole('list', { name: 'Progeny' }).getByRole('listitem')).toHaveCount(8);
});
test('runs a sequential line plan, carries a shortfall and reuses a clean template', async ({
  page,
}) => {
  await page.getByRole('tab', { name: 'Transgenic lines' }).click();
  await page.getByRole('button', { name: 'New line plan' }).click();
  await page.getByLabel('Line name').fill('Test line');
  await page.getByLabel('Planned start').fill('2020-01-01');
  await page.getByLabel('Step name').fill('First collection');
  await page.getByRole('button', { name: 'Add step' }).click();
  await page.getByLabel('Step name').nth(1).fill('Review');
  await page.getByLabel('Estimated days').nth(1).fill('2');
  await page.getByRole('button', { name: 'Add collection' }).first().click();
  await page.getByLabel('Collect', { exact: true }).selectOption('Virgin females');
  await page.getByLabel('Number needed').fill('5');
  await page.getByLabel('Source stock or vial').fill('Vial A');
  await page.getByLabel('Why collect these flies?').fill('For the review');
  await page.getByLabel('Needed for step').selectOption({ label: 'Step 2 · Review' });
  await page.getByRole('button', { name: 'Save plan', exact: true }).click();
  const queue = page.getByRole('region', { name: 'Fly Room work queue' });
  await expect(queue).toContainText('First collection');
  const now = page.getByRole('region', { name: 'Current step' });
  await expect(now).toContainText('Step 1 · First collection');
  await expect(now).toContainText('5 virgin females from Vial A');
  await page.getByRole('button', { name: 'Export PDF' }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.keys(window.__benchworkMemory?.snapshot() ?? {}).find((p) =>
          p.startsWith('Fly room/Transgenic lines/Reports/Test line '),
        ),
      ),
    )
    .toMatch(/\.pdf$/);
  await page.getByRole('button', { name: 'Fly room', exact: true }).first().click();
  await page.getByRole('tab', { name: 'Transgenic lines' }).click();
  // Three flies collected on a past day, in one batch: short of the guide of 5.
  await now.getByLabel('Collected on').fill('2020-01-02');
  await now.getByLabel('Number', { exact: true }).fill('3');
  await now.getByRole('button', { name: 'Add batch' }).click();
  await expect(now).toContainText('Collected 3 · guide 5');
  await expect
    .poll(() => file(page, 'Fly room/Transgenic lines/Test line.flyline.yaml'))
    .toContain('batches:');
  await now.getByLabel('Carry the remaining 2 to the next step').check();
  await now.getByLabel('Done on').fill('2020-01-05');
  await now.getByRole('button', { name: 'Mark step complete' }).click();
  await expect(queue).toContainText('Review');
  await expect(queue).not.toContainText('2020-01-01');
  await expect(now).toContainText('Step 2 · Review');
  await now.getByLabel('Number', { exact: true }).fill('1');
  await now.getByRole('button', { name: 'Add batch' }).click();
  await expect(now).toContainText('Collected 1 · guide 2');
  await now.getByLabel('Note').fill('Reviewed available flies');
  await now.getByRole('button', { name: 'Mark step complete' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Plan complete' })).toBeVisible();
  await expect(queue).toContainText('No pending line steps');
  await expect(page.getByRole('list', { name: 'Line timeline' })).toContainText('Review');
  await expect(page.getByRole('region', { name: 'Current step' })).toHaveCount(0);
  const saved = () => file(page, 'Fly room/Transgenic lines/Test line.flyline.yaml');
  await expect.poll(saved).toContain('Reviewed available flies');
  expect(await saved()).toContain('completedOn: 2020-01-05');

  // A finished step's dates can still change, and the plan follows.
  const first = page.locator('details', { hasText: 'Step 1 · First collection' });
  await first.locator('summary').click();
  await expect(first).toContainText('Collected 3 · guide 5');
  await first.getByLabel('Done on').fill('2020-01-03');
  await expect.poll(saved).toContain('completedOn: 2020-01-03');
  const review = page.locator('details', { hasText: 'Step 2 · Review' });
  await review.locator('summary').click();
  await expect(review).toContainText('Collected 1 · guide 2');
  await page.getByRole('button', { name: 'Save as reusable template' }).click();
  await page.getByRole('button', { name: 'Save template' }).click();
  await page.getByRole('button', { name: 'Start plan from template' }).click();
  await page.getByLabel('Line name').fill('Second line');
  await page.getByRole('button', { name: 'Save plan', exact: true }).click();
  await expect(queue).toContainText('Second line');
  await expect(now).toContainText('Collected 0 · guide 5');
});

test('sets up crosses when a line step is complete, labels them, and a label opens its cross', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Modules', exact: true }).click();
  await page.getByRole('switch', { name: /Label Studio/ }).click();
  await page.evaluate(async () => {
    const memory = window.__benchworkMemory;
    await memory?.ensureDir('Fly room/Stocks');
    await memory?.ensureDir('Fly room/Transgenic lines');
    await memory?.writeTextAtomic(
      'Fly room/Stocks/BL 36559.flystock.yaml',
      'genotype: "Drs-GFP ; Dif[1] cn bw"\nnumber: "36559"\nstatus: Healthy\n',
    );
    await memory?.writeTextAtomic(
      'Fly room/Stocks/BL 55706.flystock.yaml',
      'genotype: "y w ; DptA-mCherry"\nnumber: "55706"\nstatus: Healthy\n',
    );
    await memory?.writeTextAtomic(
      'Fly room/Transgenic lines/Reporter.flyline.yaml',
      [
        'name: Reporter',
        'start: 2026-11-24',
        'steps:',
        '  - id: g1',
        '    title: "G1 · BL 36559 virgins × BL 55706 males"',
        '    days: 14',
        '    collections:',
        '      - { id: a, group: Virgin females, count: "20", source: "BL 36559", reason: Mothers }',
        '      - { id: b, group: Males, count: "12", source: "BL 55706", reason: Fathers }',
        '  - { id: g2, title: "G2 · F1 sib-cross", days: 14, collections: [] }',
      ].join('\n'),
    );
  });
  await page.getByRole('button', { name: 'Fly room', exact: true }).first().click();
  await page.getByRole('tab', { name: 'Transgenic lines' }).click();
  const now = page.getByRole('region', { name: 'Current step' });
  await now.getByLabel('Collected on').first().fill('2026-12-01');
  await now.getByLabel('Number', { exact: true }).first().fill('20');
  await now.getByRole('button', { name: 'Add batch' }).first().click();
  await expect(now).toContainText('Collected 20 · guide 20');
  await now.getByLabel('Done on').fill('2026-12-01');
  await now.getByRole('button', { name: 'Mark step complete' }).click();

  const setup = page.getByRole('region', { name: 'Set up crosses' });
  await expect(setup).toContainText('♀ BL 36559 × ♂ BL 55706');
  await setup.getByLabel('Vials').fill('2');
  await setup.getByLabel('Temperature').selectOption('18');
  await setup.getByLabel('Set up on').fill('2026-12-01');
  await setup.getByRole('button', { name: 'Create crosses' }).click();
  await expect(setup.getByRole('status')).toHaveText('2 crosses added to the Crosses page.');
  const crosses = () =>
    page.evaluate(() =>
      Object.entries(window.__benchworkMemory?.snapshot() ?? {}).filter(([p]) =>
        p.endsWith('.flycross.yaml'),
      ),
    );
  await expect
    .poll(async () => (await crosses()).map(([p]) => p).sort())
    .toEqual([
      'Fly room/Crosses/G1 Reporter vial 1.flycross.yaml',
      'Fly room/Crosses/G1 Reporter vial 2.flycross.yaml',
    ]);
  const first = (await crosses())[0]?.[1] ?? '';
  expect(first).toContain('mother: "[[BL 36559]]"');
  expect(first).toContain('temperature: 18');
  expect(first).toContain('lineStep: g1');

  await setup.getByRole('button', { name: 'Done' }).click();

  // More vials from the day's batch, numbered on from those already made.
  const g1 = page.locator('details', { hasText: 'Step 1 · G1' });
  await g1.locator('summary').click();
  await g1.getByRole('button', { name: 'Set up crosses' }).first().click();
  const batch = g1.getByRole('region', { name: 'Set up crosses' });
  await expect(batch).toContainText('from the 1 Dec batch');
  await batch.getByRole('button', { name: 'Create crosses' }).click();
  await expect(batch.getByRole('status')).toHaveText('1 cross added to the Crosses page.');
  await expect(g1).toContainText('Crosses: vial 3');
  await batch.getByRole('button', { name: 'Make labels' }).click();
  const prompt = page.getByRole('dialog', { name: 'Your initials' });
  await prompt.getByLabel('Initials for labels').fill('RP');
  await prompt.getByLabel('Initials for labels').press('Enter');
  await expect(page.getByLabel('Template name', { exact: true })).toHaveValue(
    'G1 Reporter vial 3 label',
  );
  const label = await page.evaluate(
    () =>
      Object.entries(window.__benchworkMemory?.snapshot() ?? {}).find(([p]) =>
        p.endsWith('.label.json'),
      )?.[1] ?? '',
  );
  expect(label).toContain('"date": "1 Dec 2026 · 25 °C"');
  const code = /benchwork:\/\/c\/([0-9A-Z]{8})/.exec(label)?.[1] ?? '';
  expect(code).toMatch(/^[0-9A-Z]{8}$/);

  await page.evaluate((c) => {
    window.__benchworkMemory?.openAppLink(`benchwork://c/${c}`);
  }, code);
  await expect(
    page.locator('.fly-view').getByRole('region', { name: /^Cross G1 Reporter vial/ }),
  ).toBeVisible();
  await expect(page.getByRole('figure', { name: 'Cross dates' })).toContainText('Set up 1 Dec');
});

test('a scanned label link opens its stock', async ({ page }) => {
  await page.evaluate(async () => {
    const memory = window.__benchworkMemory;
    await memory?.ensureDir('Fly room/Stocks');
    await memory?.writeTextAtomic(
      'Fly room/Stocks/OreR.flystock.yaml',
      'genotype: + ; + ; + ; +\nstatus: Healthy\ncode: K7M2Q9XA\n',
    );
  });
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await page.evaluate(() => {
    window.__benchworkMemory?.openAppLink('benchwork://s/k7m2q9xa');
  });
  const view = page.locator('.fly-view');
  await expect(view.getByLabel('Stock details')).toContainText('K7M2Q9XA');
  await expect(view.getByRole('row', { selected: true })).toContainText('OreR');
  await page.evaluate(() => {
    window.__benchworkMemory?.openAppLink('benchwork://s/ZZZZZZZZ');
  });
  await expect(view.getByRole('status')).toContainText('No stock has the label code ZZZZZZZZ');
});

test('makes a vial label for a stock and deletes a stock after asking', async ({ page }, info) => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Modules', exact: true }).click();
  await page.getByRole('switch', { name: /Label Studio/ }).click();
  await page.getByRole('button', { name: 'Fly room', exact: true }).first().click();
  const view = page.locator('.fly-view');
  await view.getByLabel('CSV file of stocks').setInputFiles({
    name: 'stocks.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(CSV),
  });
  await expect(view.getByRole('status')).toHaveText('3 stocks added.');

  await view.getByRole('button', { name: 'Myd88-KO-CyO' }).click();
  const stock = view.getByRole('region', { name: 'Stock Myd88-KO-CyO' });
  await stock.getByRole('button', { name: 'Make label', exact: true }).click();
  const prompt = page.getByRole('dialog', { name: 'Your initials' });
  await prompt.getByLabel('Initials for labels').fill('RP');
  await prompt.getByLabel('Initials for labels').press('Enter');
  await expect(page.getByLabel('Template name', { exact: true })).toHaveValue('Myd88-KO-CyO vial');
  const saved = await page.evaluate(
    () =>
      Object.entries(window.__benchworkMemory?.snapshot() ?? {}).find(([p]) =>
        p.endsWith('.label.json'),
      )?.[1] ?? '',
  );
  expect(saved).toContain('{genotype}');
  expect(saved).toContain('"initials": "RP"');
  expect(saved).toMatch(/"link": "benchwork:\/\/s\/[0-9A-Z]{8}"/);
  expect(await file(page, 'Fly room/Stocks/Myd88-KO-CyO.flystock.yaml')).toMatch(/code: \w{8}/);

  // Long genotypes shrink and wrap so that all of it prints.
  await page.getByRole('button', { name: 'Select Text: {genotype}', exact: true }).click();
  if (
    (await page
      .getByRole('button', { name: 'Style and size', exact: true })
      .getAttribute('aria-pressed')) !== 'true'
  )
    await page.getByRole('button', { name: 'Style and size', exact: true }).click();
  await expect(page.getByLabel('Shrink to fit')).toBeChecked();
  await page
    .getByRole('textbox', { name: 'genotype', exact: true })
    .fill('Dipt2.2-lacZ, Drs-GFP, y w; Dif cn bw; P{GAL4}repo/TM3, Sb');
  if (!(await page.locator('.label-print-preview').evaluate((el) => el.hasAttribute('open'))))
    await page.getByText('Print preview', { exact: true }).click();
  const preview = page.getByRole('img', { name: 'Actual monochrome label print preview' });
  await expect(preview).toBeVisible();
  // Braces in a genotype, as in P{GAL4}, are part of it, not a field to fill.
  await expect(page.getByRole('alert')).toHaveCount(0);
  await preview.screenshot({ path: info.outputPath('long-genotype-label.png') });

  await page.getByRole('button', { name: 'Fly room', exact: true }).first().click();
  await view.getByRole('button', { name: 'Myd88-KO-CyO' }).click();
  await stock.getByRole('button', { name: 'Delete stock', exact: true }).click();
  const ask = page.getByRole('alertdialog', { name: 'Delete Myd88-KO-CyO?' });
  await ask.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(view.getByRole('button', { name: 'Myd88-KO-CyO' })).toBeVisible();
  await stock.getByRole('button', { name: 'Delete stock', exact: true }).click();
  await ask.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(view.getByRole('button', { name: 'Myd88-KO-CyO' })).toHaveCount(0);
  expect(await file(page, 'Fly room/Stocks/Myd88-KO-CyO.flystock.yaml')).toBeNull();
});

test('a stock card shows its centre, FlyBase and reference, and several stocks label at once', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Modules', exact: true }).click();
  await page.getByRole('switch', { name: /Label Studio/ }).click();
  await page.getByRole('button', { name: 'Fly room', exact: true }).first().click();
  const view = page.locator('.fly-view');
  await view.getByLabel('CSV file of stocks').setInputFiles({
    name: 'stocks.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(CSV),
  });
  await expect(view.getByRole('status')).toHaveText('3 stocks added.');

  // Bloomington's own page and FlyBase are separate links, and a DOI opens.
  await view.getByRole('button', { name: 'Myd88-KO-CyO' }).click();
  const stock = view.getByRole('region', { name: 'Stock Myd88-KO-CyO' });
  await stock.getByRole('button', { name: 'Edit', exact: true }).click();
  await stock.getByLabel('Reference').fill('Smith et al. 2024, 10.1038/s41586-024-00001-2');
  await stock.getByLabel('Reference').press('Enter');
  await stock.getByRole('button', { name: 'Done', exact: true }).click();
  const card = stock.getByLabel('Stock details');
  await expect(card.getByRole('link', { name: 'Bloomington 12345' })).toHaveAttribute(
    'href',
    'https://bdsc.indiana.edu/Home/Search?presearch=12345',
  );
  await expect(card.getByRole('link', { name: 'FBst0012345' })).toHaveAttribute(
    'href',
    'https://flybase.org/reports/FBst0012345',
  );
  await expect(card.getByRole('link', { name: /Smith et al/ })).toHaveAttribute(
    'href',
    'https://doi.org/10.1038/s41586-024-00001-2',
  );

  // Two stocks picked, one sheet of labels carrying both.
  await view.getByLabel('Pick Myd88-KO-CyO for labels').check();
  await view.getByLabel('Pick elav-Gal4; tub-Gal80ts for labels').check();
  await view.getByRole('button', { name: 'Make labels', exact: true }).click();
  const prompt = page.getByRole('dialog', { name: 'Your initials' });
  await prompt.getByLabel('Initials for labels').fill('RP');
  await prompt.getByLabel('Initials for labels').press('Enter');
  await expect(page.getByLabel('Template name', { exact: true })).toHaveValue(
    'Vial labels, 2 stocks',
  );
  await page.getByRole('button', { name: 'Batch data', exact: true }).click();
  await expect(page.getByLabel('Preview batch row').getByRole('option')).toHaveCount(2);
  const batch = await page.evaluate(
    () =>
      Object.entries(window.__benchworkMemory?.snapshot() ?? {}).find(([p]) =>
        p.endsWith('.label.json'),
      )?.[1] ?? '',
  );
  expect(batch).toContain('"rows"');
  expect(batch).toContain('Myd88-KO-CyO');
  expect(batch).toContain('elav-Gal4; tub-Gal80ts');
});

/**
 * Check records: run when asked, it finds one line entered twice, a line
 * the hand-written index names with no record, and a pathway the index and
 * the record disagree about. Then the fly lines page is built from the
 * stocks, so the index stops being a second place for the same facts.
 */
const INDEX_PAGE = [
  '---',
  'title: Fly Lines',
  'tags: ["#index"]',
  '---',
  '',
  '# Fly Lines',
  '',
  '## Reporters / Effectors',
  '',
  '| Line | Pathway | Readout |',
  '|------|---------|---------|',
  '| **UAS-PGRP-LE** | Toll activator | Overexpressed immune receptor |',
  '',
  '## Controls',
  '',
  '| Line | Purpose |',
  '|------|---------|',
  '| **OreR** (Oregon-R) | Wildtype reference, no transgenes |',
  '',
].join('\n');

const STOCKS: Record<string, string> = {
  'Fly room/Stocks/GS-Atpalpha.flystock.yaml': [
    'genotype: w ; P{Switch2}Atpalpha[GSG3285-1] ; + ; +',
    'source: Bloomington',
    'number: "59948"',
    'role: Driver',
    'status: Healthy',
    'location: Rack B',
    'vials: 3',
    'flipEvery: 14',
    'code: AAAA1111',
    '',
  ].join('\n'),
  'Fly room/Stocks/Switch2-Atpalpha.flystock.yaml': [
    'genotype: w ; P{Switch2}Atpalpha[GSG3285-1] ; + ; +',
    'source: Bloomington',
    'number: "59948"',
    'role: Driver',
    'status: Healthy',
    'location: Rack B',
    'vials: 2',
    'flipEvery: 14',
    'code: BBBB2222',
    '',
  ].join('\n'),
  'Fly room/Stocks/UAS-PGRP-LE.flystock.yaml': [
    'genotype: y w ; P{UAS-PGRP-LE} ; + ; +',
    'role: Effector',
    'pathway: Imd',
    'marks: w+mC',
    'status: Healthy',
    'location: Rack A',
    'vials: 4',
    'flipEvery: 14',
    'code: CCCC3333',
    '',
  ].join('\n'),
};

test('checks the records when asked, and builds the fly lines page from them', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(
    (stocks) => {
      const memory = window.__benchworkMemory;
      if (!memory) throw new Error('Run Playwright with VITE_PLATFORM=memory');
      memory.addFolder('C:/Records', {
        '.benchwork/config.json': JSON.stringify({
          version: 1,
          modules: { flyroom: { enabled: true } },
        }),
        ...stocks,
      });
      memory.queuePick('C:/Records');
    },
    { ...STOCKS, 'Lab Notes/Fly Lines.md': INDEX_PAGE },
  );
  await page.getByRole('button', { name: 'Open vault' }).click();
  await page.getByRole('button', { name: 'Fly room', exact: true }).first().click();

  const view = page.locator('.fly-view');
  await view.getByRole('tab', { name: 'Check records' }).click();
  const check = view.getByRole('region', { name: 'Check records' });
  // Nothing has run yet: no findings until it is asked.
  await expect(check.locator('.fly-finding')).toHaveCount(0);

  await check.getByRole('button', { name: 'Check records', exact: true }).click();
  await expect(check.getByRole('status').first()).toContainText('to look at');
  const problems = check.locator('.fly-findings').filter({ hasText: 'Wrong or contradictory' });
  await expect(problems.locator('.fly-finding')).toHaveCount(3);
  await expect(problems).toContainText('2 stocks for bloomington 59948');
  await expect(problems).toContainText('No stock record for OreR');
  await expect(problems).toContainText('UAS-PGRP-LE: pathway says two different things');

  // A mechanical fix is offered and applied; the genotype is never touched.
  const unchecked = check
    .locator('.fly-finding')
    .filter({ hasText: 'UAS-PGRP-LE has never been checked' });
  await unchecked.getByRole('button', { name: 'Checked today' }).click();
  await expect(unchecked.getByRole('status')).toHaveText('Done');
  await expect
    .poll(() => file(page, 'Fly room/Stocks/UAS-PGRP-LE.flystock.yaml'))
    .toContain('checked:');

  await check.getByRole('button', { name: 'Build the fly lines page' }).click();
  await expect.poll(() => file(page, 'Fly room/Fly lines.md')).toContain('## Drivers');
  const built = (await file(page, 'Fly room/Fly lines.md')) ?? '';
  expect(built).toContain('[[UAS-PGRP-LE]]');
  expect(built).toContain('Imd');
  // The hand-written page is left exactly as it was.
  expect(await file(page, 'Lab Notes/Fly Lines.md')).toBe(INDEX_PAGE);
});

test('designs a scheme from two lines, and saves it as a line plan', async ({ page }) => {
  // The real dual-pathway responder build: an X insertion and a chromosome 2
  // insertion, both marked w+mC, plus the chromosome 2 line that collides.
  const stocks: [string, string, string][] = [
    ['Tl.10b', 'y w P-UAS-Tl.10b-11', 'w+mC'],
    ['LC.a', 'y w ; UAS-PGRP-LC.a', 'w+mC'],
    ['Rel.His6', 'w ; UAS-Rel.His6 ; l(3)x/TM3', 'w+mC'],
    ['Bal', '+ ; Sco/CyO ; TM3/TM6', ''],
  ];
  await page.evaluate(async (rows) => {
    const memory = window.__benchworkMemory;
    await memory?.ensureDir('Fly room/Stocks');
    for (const [name, genotype, marks] of rows) {
      await memory?.writeTextAtomic(
        `Fly room/Stocks/${name}.flystock.yaml`,
        `genotype: "${genotype}"\nstatus: Healthy\n${marks === '' ? '' : `marks: ["${marks}"]\n`}`,
      );
    }
  }, stocks);

  const view = page.locator('.fly-view');
  await view.getByRole('tab', { name: 'Design a scheme' }).click();
  const scheme = view.getByRole('region', { name: 'Design a scheme' });
  await scheme.getByLabel('First line').selectOption('Tl.10b');
  await scheme.getByLabel('Second line').selectOption('LC.a');

  // The X and chromosome 2 assort, so no screen is needed, the X-linked line
  // has to mother the cross, and eye colour cannot tell the two apart.
  await expect(scheme.getByRole('heading', { name: 'Free assortment' })).toBeVisible();
  await expect(scheme).toContainText('only X from their mother');
  await expect(scheme).toContainText('never which');
  const where = scheme.getByRole('table', { name: 'Where each chromosome comes from' });
  await expect(where.getByRole('row')).toHaveCount(3);
  await expect(where).toContainText('UAS-PGRP-LC.a');

  // Generation by generation, with a step that no marker can settle.
  const steps = scheme.getByRole('list', { name: 'Generations' });
  await expect(steps.getByRole('listitem').first()).toContainText('Tl.10b virgins × LC.a males');
  await expect(steps).toContainText('By sight');
  await expect(steps).toContainText('progeny test');

  // Two insertions on chromosome 2 cannot assort: a blind screen instead.
  await scheme.getByLabel('First line').selectOption('LC.a');
  await scheme.getByLabel('Second line').selectOption('Rel.His6');
  await expect(scheme.getByRole('heading', { name: 'Recombination needed' })).toBeVisible();
  await expect(scheme).toContainText('both sit on chromosome 2');
  await expect(steps).toContainText('Recombination screen on chromosome 2');
  await expect(steps).toContainText('29 lines to screen');
  // A closer pair of insertions means many more lines.
  await scheme.getByLabel('Recombination (%)').fill('1');
  await expect(steps).toContainText('299 lines to screen');

  // Saved as a line plan, it is tracked like any other.
  await scheme.getByRole('button', { name: 'Save as a line plan' }).click();
  await expect(scheme.getByRole('status')).toContainText('Transgenic lines tab');
  const saved = () => file(page, 'Fly room/Transgenic lines/LC.a ; Rel.His6.flyline.yaml');
  await expect.poll(saved).toContain('Recombination screen');
  expect(await saved()).toContain('PCR each line');
  await view.getByRole('tab', { name: 'Transgenic lines' }).click();
  await expect(page.getByRole('region', { name: 'Fly Room work queue' })).toContainText(
    'LC.a ; Rel.His6',
  );
});

test('stocks filter by kind, and the list exports as Excel and PDF', async ({ page }) => {
  const view = page.locator('.fly-view');
  await view.getByLabel('CSV file of stocks').setInputFiles({
    name: 'stocks.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(CSV),
  });
  await expect(view.getByRole('status')).toHaveText('3 stocks added.');

  // No next flip, place or vial columns in the list.
  const list = view.getByRole('table', { name: 'Stocks', exact: true });
  await expect(list.getByRole('columnheader')).toHaveText([
    'Pick for labels',
    'Name',
    'Genotype',
    'Source',
    'Status',
  ]);

  const kinds = view.getByRole('group', { name: 'Show stocks that are' });
  await kinds.getByRole('button', { name: 'Gal80' }).click();
  await expect(list.locator('tbody tr')).toHaveCount(1);
  await expect(list.getByRole('button', { name: 'elav-Gal4; tub-Gal80ts' })).toBeVisible();
  await kinds.getByRole('button', { name: 'Balancer' }).click();
  await expect(list.locator('tbody tr')).toHaveCount(3);
  await expect(view.getByText('3 of 3 stocks')).toBeVisible();
  await kinds.getByRole('button', { name: 'Gal80' }).click();
  await view.getByLabel('Show', { exact: true }).selectOption('Quarantine');
  await expect(list.locator('tbody tr')).toHaveCount(1);

  // Export what is shown.
  await view.getByRole('button', { name: 'Export Excel' }).click();
  await expect(view.getByRole('status').filter({ hasText: 'Saved to' })).toContainText('.xlsx');
  await view.getByRole('button', { name: 'Export PDF' }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.keys(window.__benchworkMemory?.snapshot() ?? {})
          .filter((p) => p.includes('Fly room/Reports/'))
          .map((p) => p.replace(/\d{4}-\d{2}-\d{2}/, 'DAY'))
          .sort(),
      ),
    )
    .toEqual([
      'Fly room/Reports/Fly stocks (filtered) DAY.pdf',
      'Fly room/Reports/Fly stocks (filtered) DAY.xlsx',
    ]);

  await view.getByRole('button', { name: 'Show all' }).click();
  await expect(list.locator('tbody tr')).toHaveCount(3);
});
