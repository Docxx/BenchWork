// @vitest-environment node
import { SettingsStore } from './settings';
import { fakeVault, reply, scripted } from './testing';
import { Viva, examinerSystem, feedbackPage, parseFeedback, type VivaSetup } from './viva';

const NOW = () => new Date('2026-11-29T10:00:00');
const SETUP: VivaSetup = {
  sources: [{ path: 'Thesis/Chapter 3.md', title: 'Chapter 3' }],
  manner: 'tough',
  questions: 2,
};
const ask = (id: string, say: string, kind: 'main' | 'follow-up', from = 'Chapter 3 [S1]') =>
  reply([{ type: 'tool_use', id, name: 'ask_question', input: { say, kind, from } }]);
const FEEDBACK = {
  overall: 'Clear on methods, thin on alternatives [S1].',
  items: [
    { question: 1, strong: 'Knew the reporter.', weak: '', reread: '' },
    { question: 2, strong: '', weak: 'No control named.', reread: 'Chapter 3, controls [S1]' },
  ],
  weak_points: ['Name the controls for Drs-GFP.'],
};

async function setup(replies: ReturnType<typeof reply>[]) {
  const vault = fakeVault({
    'Thesis/Chapter 3.md': '# Chapter 3\n\nWe used Drs-GFP as a readout of Toll signalling.\n',
  });
  const store = new SettingsStore(vault.ctx);
  await store.setKey('sk-ant-test');
  const model = scripted(replies);
  const viva = new Viva(vault.ctx, store, model.send, NOW);
  return { vault, model, viva, store };
}

describe('the examiner', () => {
  it('is told the manner, the length and to ask through the tool', () => {
    const system = examinerSystem(SETUP);
    expect(system).toContain('Rigorous and sceptical');
    expect(system).toContain('2 main questions');
    expect(system).toContain('ask_question');
  });
});

describe('a viva', () => {
  it('discards the session before sending a chapter that has since become private', async () => {
    const { viva, store, model } = await setup([ask('q1', 'First question?', 'main')]);
    await viva.start(SETUP);
    await store.save({ ...(await store.load()), privateFolders: ['Thesis'] });
    await viva.answer('My answer.');
    expect(model.requests).toHaveLength(1);
    expect(viva.snapshot()).toMatchObject({ phase: 'setup', setup: null, turns: [], busy: false });
    expect(viva.snapshot().error).toContain('private');
  });

  it('counts the first reply before requesting a correctly formatted viva question', async () => {
    const { viva, store, model } = await setup([reply([{ type: 'text', text: 'Ready?' }])]);
    await store.addSpend(9.999, NOW());
    await viva.start(SETUP);
    expect(model.requests).toHaveLength(1);
    expect(viva.snapshot().error).toContain('$10.00');
  });

  it('sends the chapters once, cached, then answers as tool results, and ends with feedback', async () => {
    const { vault, model, viva } = await setup([
      ask('t1', 'Why Drs-GFP?', 'main'),
      ask('t2', 'Thank you. What else could raise it?', 'follow-up'),
      ask('t3', 'How would you control for that?', 'main'),
      reply([{ type: 'text', text: 'That concludes my questions.' }]),
      reply([{ type: 'tool_use', id: 't4', name: 'give_feedback', input: FEEDBACK }]),
    ]);
    await viva.start(SETUP);
    expect(viva.snapshot().turns.map((t) => t.said)).toEqual(['Why Drs-GFP?']);
    const first = model.requests[0];
    const opening = first?.messages[0]?.content as { type: string; cache_control?: unknown }[];
    expect(opening[0]).toMatchObject({ type: 'document', cache_control: { type: 'ephemeral' } });
    expect(JSON.stringify(first?.messages)).toContain('We used Drs-GFP');

    await viva.answer('It reads out Toll in the fat body.');
    await viva.answer('Stress, perhaps.');
    expect(viva.snapshot().turns.map((t) => t.kind)).toEqual(['main', 'follow-up', 'main']);
    // The chapters went once: later requests carry the same first message, so the cache is read.
    expect(JSON.stringify(model.requests[2]?.messages[0])).toBe(JSON.stringify(first?.messages[0]));
    const tool = JSON.stringify(model.requests[1]?.messages.at(-1));
    expect(tool).toContain('tool_result');
    expect(tool).toContain('It reads out Toll in the fat body.');

    // After the last main question the examiner has nothing more, so feedback follows.
    await viva.answer('With a heat-shock control.');
    const state = viva.snapshot();
    expect(state.phase).toBe('done');
    const page = vault.files.get(state.page ?? '') ?? '';
    expect(state.page).toBe('Morgan/2026-11-29 Viva practice.md');
    expect(page).toContain('# Viva practice, 2026-11-29');
    expect(page).toContain('> Why Drs-GFP?');
    expect(page).toContain('> It reads out Toll in the fat body.');
    expect(page).toContain('Weak: No control named.');
    expect(page).toContain('Reread: Chapter 3, controls [[Thesis/Chapter 3|Chapter 3]]');
    expect(page).toContain('- Name the controls for Drs-GFP.');
  });

  it('takes feedback given straight after the last answer', async () => {
    const { viva } = await setup([
      ask('t1', 'Q1?', 'main'),
      ask('t2', 'Q2?', 'main'),
      reply([{ type: 'tool_use', id: 't3', name: 'give_feedback', input: FEEDBACK }]),
    ]);
    await viva.start(SETUP);
    await viva.answer('A1');
    await viva.answer('A2');
    expect(viva.snapshot().phase).toBe('done');
  });

  it('asks for feedback itself after the last main question and its follow-ups', async () => {
    const { viva, model } = await setup([
      ask('t1', 'Q1?', 'main'),
      ask('t2', 'Q2?', 'main'),
      ask('t3', 'Push on Q2?', 'follow-up'),
      reply([{ type: 'tool_use', id: 't4', name: 'give_feedback', input: FEEDBACK }]),
    ]);
    await viva.start(SETUP);
    await viva.answer('A1');
    await viva.answer('A2');
    await viva.answer('A3');
    expect(viva.snapshot().phase).toBe('done');
    expect(JSON.stringify(model.requests.at(-1)?.messages.at(-1))).toContain('The viva is over');
  });

  it('nudges once when the examiner writes instead of asking, and keeps the question on failure', async () => {
    const { viva } = await setup([
      reply([{ type: 'text', text: 'Shall we begin?' }]),
      ask('t1', 'Why Drs-GFP?', 'main'),
    ]);
    await viva.start(SETUP);
    expect(viva.snapshot().turns).toHaveLength(1);
    // The pretend model has nothing more to say, so this answer fails.
    await viva.answer('Because.');
    expect(viva.snapshot().error).toContain('no more replies');
    expect(viva.snapshot().phase).toBe('running');
  });

  it('needs a chapter and a key', async () => {
    const { viva } = await setup([]);
    await viva.start({ ...SETUP, sources: [] });
    expect(viva.snapshot().error).toBe('Choose at least one chapter.');
    const vault = fakeVault({ 'Thesis/Chapter 3.md': 'x' });
    const keyless = new Viva(vault.ctx, new SettingsStore(vault.ctx), scripted([]).send, NOW);
    await keyless.start(SETUP);
    expect(keyless.snapshot().error).toContain('API key');
  });
});

describe('the feedback page', () => {
  it('keeps questions and answers as they were, numbered, with feedback under each', () => {
    const page = feedbackPage(
      SETUP,
      [
        { said: 'Why?', kind: 'main', from: 'Chapter 3 [S1]', answer: 'Because.' },
        { said: 'And?', kind: 'follow-up', from: '', answer: null },
      ],
      parseFeedback(FEEDBACK),
      '2026-11-29',
      new Map([['S1', '[[Thesis/Chapter 3|Chapter 3]]']]),
    );
    expect(page).toContain('### 1. Question: Chapter 3 [[Thesis/Chapter 3|Chapter 3]]');
    expect(page).toContain('### 2. Follow-up');
    expect(page).toContain('(No answer.)');
    expect(page).toContain('Tough examiner, 2 main questions');
    expect(parseFeedback({ items: [{ question: 'x' }], weak_points: [' ', 'a'] })).toEqual({
      overall: '',
      items: [],
      weakPoints: ['a'],
    });
  });
});
