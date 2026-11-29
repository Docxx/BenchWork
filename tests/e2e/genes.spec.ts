import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { expect, test } from '@playwright/test';

/** Fly room's Genes beside pages: orthologs from saved Alliance answers, no real network. */

const fixture = (name: string) =>
  readFileSync(new URL(`../../src/personal/flyroom/fixtures/${name}`, import.meta.url));

test('shows the fly genes on a page with human orthologs, and adds a line under the first mention', async ({
  page,
}) => {
  const asked: string[] = [];
  await page.route('https://*.alliancegenome.org/**', async (route) => {
    const url = route.request().url();
    asked.push(`${route.request().method()} ${url} ${route.request().postData() ?? ''}`);
    const headers = { 'access-control-allow-origin': '*' };
    if (url.includes('GENE_TSV_FB')) {
      await route.fulfill({
        status: 200,
        headers,
        body: gzipSync(fixture('alliance-genes-FB.tsv')),
      });
    } else if (url.includes('/orthologs')) {
      await route.fulfill({
        status: 200,
        headers: { ...headers, 'content-type': 'application/json' },
        body: fixture('alliance-orthologs-Myd88.json'),
      });
    } else {
      await route.fulfill({
        status: 200,
        headers: { ...headers, 'content-type': 'application/json' },
        body: fixture('alliance-diseases-MYD88.json'),
      });
    }
  });

  await page.goto('/');
  await page.evaluate(() => {
    const memory = window.__benchworkMemory;
    if (!memory) throw new Error('Run Playwright with VITE_PLATFORM=memory');
    memory.addFolder('C:/Vault', {
      '.benchwork/config.json': '{"version":1,"modules":{"flyroom":{"enabled":true}}}',
      'Lab/Toll.md':
        '# Toll\n\nKnock down Myd88 in the fat body and read out Drs.\n\nWe looked for N flies.\n',
    });
    memory.queuePick('C:/Vault');
  });
  await page.getByRole('button', { name: 'Open vault' }).click();
  const tree = page.getByRole('tree', { name: 'Notebooks' });
  await tree.getByRole('treeitem', { name: 'Lab' }).click();
  await tree.getByRole('treeitem', { name: 'Toll' }).click();

  await page.getByRole('tab', { name: 'Genes' }).click();
  const side = page.locator('.genes-widget');
  await expect(side.getByRole('button', { name: 'Myd88' })).toBeVisible();
  await expect(side.getByRole('button', { name: 'Drs' })).toBeVisible();
  // N is a short symbol and an everyday word, so plain text does not count.
  await expect(side.getByRole('button', { name: 'N', exact: true })).toHaveCount(0);

  await side.getByRole('button', { name: 'Myd88' }).click();
  await expect(side.getByText('MYD88', { exact: true })).toBeVisible();
  await expect(side.getByText('7 of 9 methods, best match both ways')).toBeVisible();
  await side.getByRole('button', { name: 'Add to page' }).click();
  const line = side.getByRole('region', { name: 'Line to add' });
  await expect(line).toContainText('Human orthologue of Myd88: MYD88 (7 of 9 methods agree');
  await line.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(side.getByText('Added under the first mention.')).toBeVisible();

  await expect
    .poll(() => page.evaluate(() => window.__benchworkMemory?.snapshot()['Lab/Toll.md'] ?? ''))
    .toContain(
      'Knock down Myd88 in the fat body and read out Drs.\n\nHuman orthologue of Myd88: [MYD88](https://www.alliancegenome.org/gene/HGNC:7562)',
    );
  // Only gene IDs went out, never the page's words.
  expect(asked.join('\n')).not.toContain('fat body');
  expect(asked.some((a) => a.includes('FB%3AFBgn0033402/orthologs'))).toBe(true);
});
