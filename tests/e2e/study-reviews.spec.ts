import { expect, test } from '@playwright/test';

/** Study Arcade: cards come back when due, from Home's Cards due today. */

const SET = [
  'title: Toll',
  'questions:',
  '  - id: q1',
  '    prompt: What does Drs-GFP report?',
  '    answer: Toll signalling in the fat body.',
  '    options: []',
  '    correct: 0',
  "    source: ''",
  '  - id: q2',
  '    prompt: Which adaptor acts below Toll?',
  '    answer: MyD88.',
  '    options: []',
  '    correct: 0',
  "    source: ''",
  '',
].join('\n');

test('reviews due cards from Home, bringing a forgotten one back once', async ({ page }) => {
  await page.goto('/');
  await page.evaluate((set) => {
    const memory = window.__benchworkMemory;
    if (!memory) throw new Error('Run Playwright with VITE_PLATFORM=memory');
    memory.addFolder('C:/Vault', {
      '.benchwork/config.json': JSON.stringify({
        version: 1,
        modules: { 'study-arcade': { enabled: true } },
      }),
      'Teaching/Quizzes/Toll.quiz.yaml': set,
    });
    memory.queuePick('C:/Vault');
  }, SET);
  await page.getByRole('button', { name: 'Open vault' }).click();

  const due = page.getByRole('article', { name: 'Home' }).getByRole('region', {
    name: 'Cards due today',
  });
  await expect(due).toContainText('Toll: 2 due');
  await due.getByRole('button', { name: 'Review' }).click();

  const grades = page.getByRole('group', { name: 'How well did you know it?' });
  await expect(page.getByText('Card 1 / 2')).toBeVisible();
  await page.getByRole('button', { name: 'Reveal answer' }).click();
  await grades.getByRole('button', { name: 'Good' }).click();
  await expect(page.getByText('Card 2 / 2')).toBeVisible();
  await page.getByRole('button', { name: 'Reveal answer' }).click();
  await grades.getByRole('button', { name: 'Again' }).click();
  // Forgotten, so it comes round again at the end.
  await expect(page.getByText('Card 3 / 3')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Which adaptor acts below Toll?' })).toBeVisible();
  await page.getByRole('button', { name: 'Reveal answer' }).click();
  await grades.getByRole('button', { name: 'Good' }).click();
  await expect(page.getByRole('status')).toContainText(
    'Reviewed 3 cards. Nothing more is due today.',
  );

  const reviews = await page.evaluate(
    () => window.__benchworkMemory?.snapshot()['Teaching/Quizzes/Toll.reviews.json'] ?? '',
  );
  const cards = (JSON.parse(reviews) as { cards: Record<string, { interval: number }> }).cards;
  expect(cards['q1']?.interval).toBe(1);
  expect(cards['q2']?.interval).toBe(1);
  expect(
    await page.evaluate(
      () => window.__benchworkMemory?.snapshot()['Teaching/Quizzes/Toll.quiz.yaml'] ?? '',
    ),
  ).toBe(SET);
});
