// @vitest-environment node
import { Conversation, MAX_STEPS, titleFrom } from './conversation';
import { SettingsStore, costOf, isPrivate, parseSettings } from './settings';
import { SourceBook, citedIds, splitCitations } from './sources';
import { buildTools, readable, toolName } from './tools';
import { fakeVault, reply, scripted } from './testing';

const NOW = () => new Date('2026-11-28T10:00:00');

async function withKey(vault: ReturnType<typeof fakeVault>) {
  const store = new SettingsStore(vault.ctx);
  await store.setKey('sk-ant-test');
  return store;
}

describe('assistant settings', () => {
  it('falls back to safe defaults for anything odd', () => {
    expect(parseSettings(null)).toEqual({
      model: 'claude-opus-5-5',
      privateFolders: [],
      monthlyLimit: 10,
      makeChanges: true,
    });
    expect(
      parseSettings({ model: 'gpt', privateFolders: ['/Admin/', 3, 'Admin'], monthlyLimit: -1 }),
    ).toEqual({
      model: 'claude-opus-5-5',
      privateFolders: ['Admin'],
      monthlyLimit: 10,
      makeChanges: true,
    });
    expect(parseSettings({ makeChanges: false }).makeChanges).toBe(false);
  });

  it('treats a folder and everything inside it as private, ignoring case', () => {
    const settings = parseSettings({ privateFolders: ['Admin/Receipts'] });
    expect(isPrivate('admin/receipts/taxi.md', settings)).toBe(true);
    expect(isPrivate('Admin/Receipts', settings)).toBe(true);
    expect(isPrivate('Admin/Receipts old/x.md', settings)).toBe(false);
    expect(isPrivate('Admin/plan.md', settings)).toBe(false);
  });

  it('prices a reply from its token counts', () => {
    expect(
      costOf('claude-opus-5-5', {
        input_tokens: 1_000_000,
        output_tokens: 100_000,
        cache_read_input_tokens: 1_000_000,
        cache_creation_input_tokens: 0,
      }),
    ).toBeCloseTo(4 + 2 + 0.2);
  });

  it('keeps the key on the device and spend in the vault, by month', async () => {
    const vault = fakeVault({});
    const store = new SettingsStore(vault.ctx);
    expect(await store.key()).toBeNull();
    await store.setKey('  sk-ant-x  ');
    expect(await store.key()).toBe('sk-ant-x');
    expect(vault.stored.size).toBe(0);
    await store.addSpend(1.5, new Date('2026-11-02'));
    expect(await store.spent(new Date('2026-11-30'))).toBe(1.5);
    expect(await store.spent(new Date('2026-12-01'))).toBe(0);
    await store.setKey(null);
    expect(await store.key()).toBeNull();
  });

  it('includes both chat and viva charges when their replies finish together', async () => {
    const store = new SettingsStore(fakeVault({}).ctx);
    await Promise.all([store.addSpend(5, NOW()), store.addSpend(5, NOW())]);
    await expect(store.forRequest(NOW())).rejects.toThrow('$10.00');
  });
});

describe('citations', () => {
  it('splits an answer at single and grouped citations', () => {
    const book = new SourceBook();
    const a = book.add({ path: 'A.md', title: 'A' });
    const b = book.add({ path: 'B.md', title: 'B' });
    expect(book.add({ path: 'A.md', title: 'A again' })).toBe(a);
    expect(splitCitations('One [S1]. Two [S1, S2]. Bad [S9].', book)).toEqual([
      { text: 'One ' },
      { source: a },
      { text: '. Two ' },
      { source: a },
      { source: b },
      { text: '. Bad ' },
      { missing: 'S9' },
      { text: '.' },
    ]);
    expect(citedIds('x [S2] y [S1, S2]')).toEqual(['S2', 'S1']);
  });
});

describe('assistant tools', () => {
  it('never reads private folders, hidden folders or paths outside the vault', () => {
    const settings = parseSettings({ privateFolders: ['Admin'] });
    expect(readable('Lab/Run.md', settings)).toBe(true);
    expect(readable('Admin/receipt.md', settings)).toBe(false);
    expect(readable('.benchwork/modules/ai/settings.json', settings)).toBe(false);
    expect(readable('../secret.md', settings)).toBe(false);
    expect(readable('Lab/../Admin/x.md', settings)).toBe(false);
    expect(readable('/etc/passwd', settings)).toBe(false);
  });

  it('leaves private folders and past conversations out of search, and labels the rest', async () => {
    const vault = fakeVault({
      'Lab/Toll.md': 'Toll readout is Drs-GFP',
      'Admin/Toll invoice.md': 'Toll invoice',
      'Morgan/2026-11-27 Toll.md': 'Toll answer',
    });
    const book = new SourceBook();
    const tools = buildTools(vault.ctx, parseSettings({ privateFolders: ['Admin'] }), book);
    const out = await tools.get('search')?.run({ query: 'Toll' });
    expect(out).toContain('[S1] Toll (Lab/Toll.md)');
    expect(out).not.toContain('Admin');
    expect(out).not.toContain('Morgan/');
    expect(await tools.get('read')?.run({ path: 'Admin/Toll invoice.md' })).toContain('private');
  });

  it('reads long files in parts', async () => {
    const vault = fakeVault({ 'Lab/Long.md': 'x'.repeat(30_000) });
    const tools = buildTools(vault.ctx, parseSettings({}), new SourceBook());
    const first = await tools.get('read')?.run({ path: 'Lab/Long.md' });
    expect(first).toContain('read again with offset 12000');
    const last = await tools.get('read')?.run({ path: 'Lab/Long.md', offset: 24_000 });
    expect(last).not.toContain('read again');
  });

  it('offers tools from other modules under safe names, with their sources labelled, holding back any that touch a private folder', async () => {
    const vault = fakeVault(
      {},
      {
        tools: [
          {
            id: 'flyroom.findStock',
            title: 'Find fly stocks',
            description: 'Finds stocks',
            input: { query: { type: 'string' } },
            required: ['query'],
            run: (input) =>
              Promise.resolve({
                text:
                  input['query'] === 'all'
                    ? 'Myd88-KO is in Rack 2; the secret'
                    : 'Myd88-KO is in Rack 2',
                sources: [
                  { path: 'Fly room/Stocks/Myd88-KO.flystock.yaml', title: 'Myd88-KO' },
                  ...(input['query'] === 'all'
                    ? [{ path: 'Admin/secret.md', title: 'Secret' }]
                    : []),
                ],
              }),
          },
        ],
      },
    );
    const tools = buildTools(
      vault.ctx,
      parseSettings({ privateFolders: ['Admin'] }),
      new SourceBook(),
    );
    const name = toolName('flyroom.findStock');
    expect(name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
    const out = await tools.get(name)?.run({ query: 'Myd88' });
    expect(out).toContain('[S1] Myd88-KO (Fly room/Stocks/Myd88-KO.flystock.yaml)');
    // A tool that let a private file through sends none of its answer.
    const leaky = await tools.get(name)?.run({ query: 'all' });
    expect(leaky).toContain('in a private folder, so none of it was sent');
    expect(leaky).not.toContain('secret');
    expect(leaky).not.toContain('Rack 2');
  });
});

describe('a conversation', () => {
  it('searches, answers with sources, saves the page and counts the cost', async () => {
    const vault = fakeVault({ 'Lab/Toll.md': 'We chose Drs-GFP as the Toll readout on 3 Nov.' });
    const model = scripted([
      reply([
        { type: 'text', text: 'Let me look.' },
        { type: 'tool_use', id: 't1', name: 'search', input: { query: 'Toll readout' } },
      ]),
      reply([{ type: 'text', text: 'You chose Drs-GFP on 3 November [S1].' }]),
    ]);
    const chat = new Conversation(vault.ctx, await withKey(vault), model.send, NOW);
    await chat.ask('What did I pick as the Toll readout?', 'Lab/Plan.md');

    const turn = chat.snapshot().turns[0];
    expect(turn).toMatchObject({
      answer: 'You chose Drs-GFP on 3 November [S1].',
      steps: ['Searching for "Toll readout"'],
      error: null,
      done: true,
    });
    expect(model.keys[0]).toBe('sk-ant-test');

    const first = model.requests[0];
    expect(first?.model).toBe('claude-opus-5-5');
    expect(JSON.stringify(first?.messages)).toContain('Today is 2026-11-28');
    expect(JSON.stringify(first?.messages)).toContain('Lab/Plan.md');
    // The second request carries the tool result after the model's own turn.
    const second = model.requests[1];
    expect(second?.messages.at(-1)).toMatchObject({
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 't1' }],
    });

    const page = chat.snapshot().page;
    expect(page).toBe('Morgan/2026-11-28 What did I pick as the Toll readout.md');
    const saved = vault.files.get(page ?? '') ?? '';
    expect(saved).toContain('You chose Drs-GFP on 3 November [[Lab/Toll|S1]].');
    expect(saved).toContain('- S1: [[Lab/Toll|Toll]]');

    const store = new SettingsStore(vault.ctx);
    expect(await store.spent(NOW())).toBeCloseTo(2 * costOf('claude-opus-5-5', reply([]).usage));
  });

  it('keeps one page for a whole conversation, and a new one after starting again', async () => {
    const vault = fakeVault({});
    const model = scripted([
      reply([{ type: 'text', text: 'First.' }]),
      reply([{ type: 'text', text: 'Second.' }]),
      reply([{ type: 'text', text: 'Third.' }]),
    ]);
    const chat = new Conversation(vault.ctx, await withKey(vault), model.send, NOW);
    await chat.ask('One?', null);
    await chat.ask('Two?', null);
    const page = chat.snapshot().page ?? '';
    expect(vault.files.get(page)).toContain('Second.');
    expect(JSON.stringify(model.requests[1]?.messages)).toContain('First.');
    chat.reset();
    await chat.ask('One?', null);
    expect(chat.snapshot().page).not.toBe(page);
    expect(model.requests[2]?.messages).toHaveLength(1);
  });

  it('appends the next turn to the edited page and keeps earlier answers as corrected', async () => {
    const vault = fakeVault({});
    const model = scripted([
      reply([{ type: 'text', text: 'Original answer.' }]),
      reply([{ type: 'text', text: 'Follow-up answer.' }]),
    ]);
    const chat = new Conversation(vault.ctx, await withKey(vault), model.send, NOW);
    await chat.ask('First question?', null);
    const page = chat.snapshot().page ?? '';
    const corrected =
      (await vault.ctx.vault.readText(page)).replace('Original answer.', 'My corrected answer.') +
      '\nSee my notes below.\n';
    vault.files.set(page, corrected);
    await chat.ask('Second question?', null);
    expect(vault.files.get(page)).toBe(
      corrected + '\n## Question\n\nSecond question?\n\n## Answer\n\nFollow-up answer.\n',
    );
  });

  it('checks all previous tool results against the current private folders before sending', async () => {
    const vault = fakeVault({ 'Notes/Plan.md': 'Project timetable' });
    const store = await withKey(vault);
    const model = scripted([
      reply([{ type: 'tool_use', name: 'search', id: 'search', input: { query: 'timetable' } }]),
      reply([{ type: 'text', text: 'I found the plan.' }]),
      reply([{ type: 'text', text: 'Yes.' }]),
      reply([{ type: 'text', text: 'A fresh answer.' }]),
    ]);
    const chat = new Conversation(vault.ctx, store, model.send, NOW);
    await chat.ask('Where is the timetable?', null);
    await store.save({ ...(await store.load()), privateFolders: ['Other'] });
    await chat.ask('Did you find it?', null);
    expect(model.requests).toHaveLength(3);
    await store.save({ ...(await store.load()), privateFolders: ['notes'] });
    await chat.ask('Anything else?', null);
    expect(model.requests).toHaveLength(3);
    expect(chat.snapshot().turns.at(-1)?.error).toContain('Start a new conversation');
    chat.reset();
    await chat.ask('A fresh question?', null);
    expect(model.requests).toHaveLength(4);
    expect(model.requests.at(-1)?.messages).toHaveLength(1);
  });

  it('holds back a tool result if its source becomes private during the question', async () => {
    const vault = fakeVault({});
    const store = await withKey(vault);
    const model = scripted([
      reply([{ type: 'tool_use', name: 'list_items', id: 'list', input: {} }]),
    ]);
    vi.spyOn(vault.ctx.app, 'items').mockImplementation(async () => {
      await store.save({ ...(await store.load()), privateFolders: ['Notes'] });
      return [{ path: 'Notes/Plan.md', title: 'Plan', type: 'page', changed: null }];
    });
    const chat = new Conversation(vault.ctx, store, model.send, NOW);
    await chat.ask('What pages are there?', null);
    expect(model.requests).toHaveLength(1);
    expect(chat.snapshot().turns.at(-1)?.error).toContain('privacy');
  });

  it('asks for a key before anything is sent', async () => {
    const vault = fakeVault({});
    const model = scripted([]);
    const chat = new Conversation(vault.ctx, new SettingsStore(vault.ctx), model.send, NOW);
    await chat.ask('Hello?', null);
    expect(chat.snapshot().turns[0]?.error).toContain('API key');
    expect(model.requests).toHaveLength(0);
  });

  it('stops at the monthly limit', async () => {
    const vault = fakeVault({});
    const store = await withKey(vault);
    await store.addSpend(10, NOW());
    const model = scripted([]);
    const chat = new Conversation(vault.ctx, store, model.send, NOW);
    await chat.ask('Hello?', null);
    expect(chat.snapshot().turns[0]?.error).toContain('$10.00');
    expect(model.requests).toHaveLength(0);
  });

  it('stops between tool calls when the first reply reaches the spending limit', async () => {
    const vault = fakeVault({});
    const store = await withKey(vault);
    await store.addSpend(9.999, NOW());
    const model = scripted([
      reply([{ type: 'tool_use', id: 'list', name: 'list_items', input: {} }]),
    ]);
    const chat = new Conversation(vault.ctx, store, model.send, NOW);
    await chat.ask('What changed?', null);
    expect(model.requests).toHaveLength(1);
    expect(chat.snapshot().turns.at(-1)?.error).toContain('$10.00');
    expect(await store.spent(NOW())).toBeGreaterThan(10);
  });

  it('gives up after too many steps, and the next question starts clean', async () => {
    const vault = fakeVault({});
    const loop = Array.from({ length: MAX_STEPS }, (_, i) =>
      reply([{ type: 'tool_use', id: `t${String(i)}`, name: 'list_items', input: {} }]),
    );
    const model = scripted([...loop, reply([{ type: 'text', text: 'Fine.' }])]);
    const chat = new Conversation(vault.ctx, await withKey(vault), model.send, NOW);
    await chat.ask('Loop?', null);
    expect(chat.snapshot().turns[0]?.error).toContain('too many steps');
    await chat.ask('Again?', null);
    expect(model.requests.at(-1)?.messages).toHaveLength(1);
    expect(chat.snapshot().turns[1]?.answer).toBe('Fine.');
  });

  it('tells the model when a tool does not exist, and carries on', async () => {
    const vault = fakeVault({});
    const model = scripted([
      reply([{ type: 'tool_use', id: 't1', name: 'delete_everything', input: {} }]),
      reply([{ type: 'text', text: 'I cannot do that.' }]),
    ]);
    const chat = new Conversation(vault.ctx, await withKey(vault), model.send, NOW);
    await chat.ask('Tidy up', null);
    expect(model.requests[1]?.messages.at(-1)).toMatchObject({
      content: [{ is_error: true, content: 'No tool called delete_everything.' }],
    });
    expect(chat.snapshot().turns[0]?.answer).toBe('I cannot do that.');
  });

  it('makes a safe, short page title from a question', () => {
    expect(titleFrom('What is [[this]]: a/b?')).toBe('What is this a b');
    expect(titleFrom('')).toBe('Conversation');
    expect(titleFrom('word '.repeat(30)).length).toBeLessThanOrEqual(60);
  });
});

describe('actions from other modules', () => {
  const picture = {
    kind: 'image' as const,
    title: 'Handwriting',
    path: 'Lab/attachments/Ink 1.ink.json',
    mediaType: 'image/png' as const,
    data: 'iVBORw0KGgo=',
  };
  const schema = {
    type: 'object',
    properties: { note: { type: 'string' } },
    required: ['note'],
    additionalProperties: false,
  };

  async function settle(chat: Conversation) {
    await vi.waitFor(() => {
      expect(chat.snapshot().busy).toBe(false);
    });
  }

  it('sends a picture, and hands the answer to the module that asked', async () => {
    const vault = fakeVault({});
    const model = scripted([
      reply([
        { type: 'text', text: 'One word was hard to read.' },
        { type: 'tool_use', id: 't1', name: 'give_answer', input: { note: '## Bench notes' } },
      ]),
    ]);
    const chat = new Conversation(vault.ctx, await withKey(vault), model.send, NOW);
    const use = vi.fn();
    chat.start({
      question: 'Turn this into a lab note.',
      label: 'Make a lab note',
      edit: false,
      attach: [picture],
      answer: { describe: 'the lab note', schema, use },
    });
    await settle(chat);

    expect(use).toHaveBeenCalledWith({ note: '## Bench notes' });
    expect(chat.snapshot().turns[0]).toMatchObject({
      label: 'Make a lab note',
      attached: ['Handwriting'],
      handed: true,
      answer: 'One word was hard to read.',
      error: null,
    });
    const sent = model.requests[0];
    const content = sent?.messages[0]?.content as { type: string; text?: string }[];
    expect(content[0]).toMatchObject({ type: 'image', source: { media_type: 'image/png' } });
    expect(content.at(-1)?.text).toContain('[S1] Handwriting (picture, from Lab/attachments');
    expect(sent?.tools?.find((t) => 'name' in t && t.name === 'give_answer')).toMatchObject({
      strict: true,
      input_schema: schema,
    });
    const saved = vault.files.get(chat.snapshot().page ?? '') ?? '';
    expect(saved).toContain('## Make a lab note');
    expect(saved).toContain('Sent with it: Handwriting.');
  });

  it('asks once more when the model answers in text instead', async () => {
    const vault = fakeVault({});
    const model = scripted([
      reply([{ type: 'text', text: 'Here is the note: ...' }]),
      reply([{ type: 'tool_use', id: 't1', name: 'give_answer', input: { note: 'x' } }]),
    ]);
    const chat = new Conversation(vault.ctx, await withKey(vault), model.send, NOW);
    const use = vi.fn();
    chat.start({
      question: 'Note?',
      label: 'Make a lab note',
      edit: false,
      answer: { describe: 'the note', schema, use },
    });
    await settle(chat);
    expect(JSON.stringify(model.requests[1]?.messages.at(-1))).toContain('give_answer tool');
    expect(use).toHaveBeenCalledWith({ note: 'x' });
  });

  it('sends a PDF as a document, but never one in a private folder', async () => {
    const vault = fakeVault({ 'Papers/Toll.pdf': '%PDF-1.7', 'Admin/Pay.pdf': '%PDF-1.7' });
    const store = await withKey(vault);
    await store.save({ ...(await store.load()), privateFolders: ['Admin'] });
    const model = scripted([reply([{ type: 'text', text: 'It is about Toll [S1].' }])]);
    const chat = new Conversation(vault.ctx, store, model.send, NOW);

    chat.start({
      question: 'Summarise.',
      label: 'Summarise',
      edit: false,
      attach: [{ kind: 'pdf', title: 'Pay', path: 'Admin/Pay.pdf' }],
    });
    await settle(chat);
    expect(chat.snapshot().turns[0]?.error).toContain('private');
    expect(model.requests).toHaveLength(0);

    chat.start({
      question: 'Summarise.',
      label: 'Summarise',
      edit: false,
      attach: [{ kind: 'pdf', title: 'Toll paper', path: 'Papers/Toll.pdf' }],
    });
    await settle(chat);
    const content = model.requests[0]?.messages[0]?.content as { type: string }[];
    expect(content[0]).toMatchObject({
      type: 'document',
      title: 'Toll paper',
      source: { media_type: 'application/pdf', data: btoa('%PDF-1.7') },
    });
    expect(chat.sources().get('S1')?.path).toBe('Papers/Toll.pdf');
  });

  it('sends a page as text without its properties, but never a private one', async () => {
    const vault = fakeVault({
      'Lab/Plan.md': '---\nid: 7\n---\n# Plan\n\nCrosses.\n',
      'Admin/Pay.md': '# Pay\n',
    });
    const store = await withKey(vault);
    await store.save({ ...(await store.load()), privateFolders: ['Admin'] });
    const model = scripted([reply([{ type: 'text', text: 'Done.' }])]);
    const chat = new Conversation(vault.ctx, store, model.send, NOW);
    chat.start({
      question: 'Summarise.',
      label: 'Summarise',
      edit: false,
      attach: [{ kind: 'page', title: 'Pay', path: 'Admin/Pay.md' }],
    });
    await settle(chat);
    expect(chat.snapshot().turns[0]?.error).toContain('private');
    chat.start({
      question: 'Summarise.',
      label: 'Summarise',
      edit: false,
      attach: [{ kind: 'page', title: 'Plan', path: 'Lab/Plan.md' }],
    });
    await settle(chat);
    const content = model.requests[0]?.messages[0]?.content as { type: string }[];
    expect(content[0]).toMatchObject({
      type: 'document',
      title: 'Plan',
      source: { type: 'text', data: '# Plan\n\nCrosses.\n' },
    });
  });

  it('rechecks privacy for an action with unattributed guidance waiting in the draft box', async () => {
    const vault = fakeVault({});
    const store = await withKey(vault);
    const settings = await store.load();
    const model = scripted([]);
    const chat = new Conversation(vault.ctx, store, model.send, NOW);
    chat.start({
      question: 'Summarise the meeting.',
      guidance: 'The meeting record contains a draft agenda.',
      label: 'Meeting summary',
      edit: true,
    });
    const saving = store.save({ ...settings, privateFolders: ['Meetings'] });
    await chat.ask('Summarise the meeting.', null, chat.snapshot().draft ?? {});
    await saving;
    expect(model.requests).toHaveLength(0);
    expect(chat.snapshot().turns.at(-1)?.error).toContain('privacy');
  });

  it('waits in the box when the person holds Shift, and will not start while busy', async () => {
    const vault = fakeVault({});
    const model = scripted([reply([{ type: 'text', text: 'Done.' }])]);
    const chat = new Conversation(vault.ctx, await withKey(vault), model.send, NOW);
    chat.start({ question: 'Summarise.', label: 'Summarise', edit: true, attach: [picture] });
    expect(chat.snapshot().draft).toMatchObject({ question: 'Summarise.', label: 'Summarise' });
    expect(model.requests).toHaveLength(0);

    const draft = chat.snapshot().draft;
    const asking = chat.ask('Summarise briefly.', null, draft ?? {});
    expect(() => {
      chat.start({ question: 'Again', label: 'Again', edit: false });
    }).toThrow('still answering');
    await asking;
    expect(chat.snapshot().draft).toBeNull();
    expect(JSON.stringify(model.requests[0]?.messages)).toContain('Summarise briefly.');
    expect(chat.snapshot().turns[0]?.attached).toEqual(['Handwriting']);
  });
});
