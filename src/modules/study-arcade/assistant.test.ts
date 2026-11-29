// @vitest-environment node
import { createModuleContext } from '@core/modules/context';
import { createContributions } from '@core/modules/contributions';
import { manifest } from '@core/modules/testModules';
import { MemoryAdapter } from '@core/platform/memory';
import { CARDS_SCHEMA, flashcardsAction, parseCards, sourceLink } from './assistant';
import { dueBySet } from './DueCards';
import { parseBank } from './model';
import { StudySession } from './session';

async function setup() {
  const platform = new MemoryAdapter({ folders: { 'C:/Vault': {} } });
  await platform.setVaultRoot('C:/Vault');
  const { ctx } = createModuleContext(manifest('study-arcade'), {
    platform,
    device: 'desktop',
    contributions: createContributions(),
  });
  ctx.app.notify = () => undefined;
  return { ctx, session: new StudySession(ctx) };
}

const ANSWER = {
  cards: [
    {
      question: 'What does Drs-GFP report?',
      answer: 'Toll signalling in the fat body.',
      where: 'Reporter',
    },
    { question: 'Which adaptor acts below Toll?', answer: 'MyD88.', where: '' },
    { question: 'what does drs-gfp report?', answer: 'A repeat.', where: '' },
    { question: '', answer: 'No question.', where: '' },
  ],
};

describe('flashcards from Morgan', () => {
  it('asks for closed answers and keeps only real, different cards', () => {
    const closed = (schema: unknown): boolean => {
      if (typeof schema !== 'object' || schema === null) return true;
      const s = schema as Record<string, unknown>;
      if (s['type'] === 'object' && s['additionalProperties'] !== false) return false;
      return Object.values(s).every(closed);
    };
    expect(closed(CARDS_SCHEMA)).toBe(true);
    expect(parseCards(ANSWER).map((c) => c.question)).toEqual([
      'What does Drs-GFP report?',
      'Which adaptor acts below Toll?',
    ]);
  });

  it('links each card to its heading, or its PDF page', () => {
    expect(sourceLink('Lab/Toll.md', 'Reporter')).toBe('[[Lab/Toll#Reporter]]');
    expect(sourceLink('Lab/Toll.md', '')).toBe('[[Lab/Toll]]');
    expect(sourceLink('Papers/Drs.pdf', '3')).toBe('[[Papers/Drs.pdf#page=3]]');
    expect(sourceLink('Papers/Drs.pdf', 'Results')).toBe('[[Papers/Drs.pdf]]');
  });

  it('adds ticked cards as a new set, which is then due for review', async () => {
    const { ctx, session } = await setup();
    const action = flashcardsAction(ctx, session, 'page');
    expect(action.shows?.({ path: 'Lab/Toll.md' })).toBe(true);
    expect(flashcardsAction(ctx, session, 'pdf').shows?.({ path: 'Lab/Toll.md' })).toBe(false);
    const request = await action.ask({ path: 'Lab/Toll.md' });
    expect(request?.attach).toEqual([{ kind: 'page', title: 'Toll', path: 'Lab/Toll.md' }]);
    const offered = await request?.answer?.use(ANSWER);
    expect(offered?.pick?.items).toHaveLength(2);
    await offered?.choices[0]?.run([1]);

    const sets = await ctx.vault.listDir('Teaching/Quizzes');
    expect(sets.map((s) => s.name)).toEqual(['Toll cards.quiz.yaml']);
    const bank = parseBank((await ctx.vault.readRecord(sets[0]?.path ?? '')).data);
    expect(bank.questions.map((q) => [q.prompt, q.source])).toEqual([
      ['Which adaptor acts below Toll?', '[[Lab/Toll]]'],
    ]);
    expect(await dueBySet(ctx, '2026-11-29')).toEqual([
      { path: sets[0]?.path, title: 'Toll cards', due: 1 },
    ]);
  });

  it('adds to the set open in Study Arcade through it, keeping edits not yet saved', async () => {
    const { ctx, session } = await setup();
    await session.create();
    session.edit({ ...session.state.bank, title: 'Viva' });
    const request = await flashcardsAction(ctx, session, 'page').ask({ path: 'Lab/Toll.md' });
    const offered = await request?.answer?.use(ANSWER);
    ctx.app.choose = () => Promise.resolve(session.state.path);
    await offered?.choices[1]?.run([0]);
    const bank = parseBank((await ctx.vault.readRecord(session.state.path)).data);
    expect(bank.title).toBe('Viva');
    expect(bank.questions.map((q) => q.prompt)).toEqual(['What does Drs-GFP report?']);
  });
});

describe('reviewing in a session', () => {
  it('writes each grade beside the set, leaving the set as it was', async () => {
    const { ctx, session } = await setup();
    await session.create();
    const id = session.state.bank.questions[0]?.id ?? '';
    const before = await ctx.vault.readText(session.state.path);
    await session.grade(id, 'good', '2026-11-29');
    expect(await ctx.vault.readText(session.state.path)).toBe(before);
    const saved = JSON.parse(
      await ctx.vault.readText(session.state.path.replace('.quiz.yaml', '.reviews.json')),
    ) as { cards: Record<string, { due: string }> };
    expect(saved.cards[id]?.due).toBe('2026-11-30');
    await session.select(session.state.path);
    expect(session.state.reviews.cards[id]?.due).toBe('2026-11-30');
  });
});
