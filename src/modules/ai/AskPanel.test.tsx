import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import manifestJson from './manifest.json';
import { validateManifest } from '@core/modules/manifest';
import { AskPanel } from './AskPanel';
import { Conversation } from './conversation';
import { SettingsPanel } from './SettingsPanel';
import { SettingsStore } from './settings';
import { fakeVault, reply, scripted } from './testing';

const NOW = () => new Date('2026-11-28T10:00:00');

it('has a valid manifest that only reaches the Anthropic API', () => {
  const result = validateManifest(manifestJson, 'ai');
  expect(result).toMatchObject({
    ok: true,
    manifest: { id: 'ai', defaultEnabled: false, network: ['api.anthropic.com'] },
  });
});

it('asks, shows the answer with numbered sources, and opens a source', async () => {
  const vault = fakeVault({ 'Lab/Toll.md': 'Drs-GFP is the Toll readout.' });
  const store = new SettingsStore(vault.ctx);
  await store.setKey('sk-ant-test');
  const model = scripted([
    reply([{ type: 'tool_use', id: 't1', name: 'search', input: { query: 'Toll' } }]),
    reply([
      { type: 'text', text: 'The readout is **Drs-GFP** [S1].\n\n- Chosen in November [S1]' },
    ]),
  ]);
  const conversation = new Conversation(vault.ctx, store, model.send, NOW);
  render(<AskPanel ctx={vault.ctx} conversation={conversation} page="Lab/Plan.md" />);

  expect(screen.getByText(/Ask about anything in your vault/)).toBeTruthy();
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'About this page' }).checked).toBe(
    true,
  );
  fireEvent.change(screen.getByRole('textbox', { name: 'Question' }), {
    target: { value: 'What is the Toll readout?' },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    await Promise.resolve();
  });

  await waitFor(() => {
    expect(screen.getByText('Drs-GFP').tagName).toBe('STRONG');
  });
  expect(screen.getByText('What is the Toll readout?')).toBeTruthy();
  const cites = screen.getAllByRole('button', { name: 'Source: Toll' });
  expect(cites).toHaveLength(2);
  expect(cites[0]?.textContent).toBe('1');
  expect(screen.getByRole('list', { name: 'Sources' }).textContent).toBe('Toll');

  fireEvent.click(cites[0] as HTMLElement);
  expect(vault.opened).toEqual(['Lab/Toll.md']);

  fireEvent.click(screen.getByRole('button', { name: 'Insert at cursor' }));
  expect(vault.inserted[0]).toBe('The readout is **Drs-GFP**.\n\n- Chosen in November');

  fireEvent.click(screen.getByRole('button', { name: 'Open saved page' }));
  expect(vault.opened.at(-1)).toMatch(/^Morgan\/2026-11-28 /);

  fireEvent.click(screen.getByRole('button', { name: 'New conversation' }));
  expect(screen.getByText(/Ask about anything in your vault/)).toBeTruthy();
});

it('shows why a question could not be answered', async () => {
  const vault = fakeVault({});
  const conversation = new Conversation(
    vault.ctx,
    new SettingsStore(vault.ctx),
    scripted([]).send,
    NOW,
  );
  render(<AskPanel ctx={vault.ctx} conversation={conversation} page={null} />);
  expect(screen.queryByRole('checkbox', { name: 'About this page' })).toBeNull();
  fireEvent.change(screen.getByRole('textbox', { name: 'Question' }), { target: { value: 'Hi' } });
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Question' }), { key: 'Enter' });
  expect((await screen.findByRole('alert')).textContent).toContain('API key');
});

it('saves a key, a model, a limit and private folders', async () => {
  const vault = fakeVault({ 'Admin/a.md': '', 'Lab/b.md': '' });
  const store = new SettingsStore(vault.ctx);
  render(<SettingsPanel ctx={vault.ctx} store={store} />);

  fireEvent.change(await screen.findByLabelText('Anthropic API key'), {
    target: { value: 'sk-ant-new' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save key' }));
  await screen.findByText(/A key is saved on this device/);
  expect(await store.key()).toBe('sk-ant-new');

  fireEvent.click(screen.getByRole('radio', { name: /Sonnet 5.5/ }));
  fireEvent.change(screen.getByLabelText('Monthly limit in US dollars'), {
    target: { value: '25' },
  });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Admin' }));
  await waitFor(async () => {
    expect(await store.load()).toEqual({
      model: 'claude-sonnet-5-5',
      monthlyLimit: 25,
      makeChanges: true,
      privateFolders: ['Admin'],
    });
  });

  fireEvent.click(screen.getByRole('button', { name: 'Remove key' }));
  await screen.findByRole('button', { name: 'Save key' });
  expect(await store.key()).toBeNull();
});

it("puts an action's question in the box to change before it is sent", async () => {
  const vault = fakeVault({});
  const store = new SettingsStore(vault.ctx);
  await store.setKey('sk-ant-test');
  const model = scripted([reply([{ type: 'text', text: 'Short summary.' }])]);
  const conversation = new Conversation(vault.ctx, store, model.send, NOW);
  render(<AskPanel ctx={vault.ctx} conversation={conversation} page="Lab/Plan.md" />);

  act(() => {
    conversation.start({ question: 'Summarise this.', label: 'Summarise', edit: true });
  });
  const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Question' });
  expect(box.value).toBe('Summarise this.');
  expect(screen.getByText(/Change the question if you like/)).toBeTruthy();
  expect(screen.queryByRole('checkbox', { name: 'About this page' })).toBeNull();

  fireEvent.change(box, { target: { value: 'Summarise this in one line.' } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    await Promise.resolve();
  });
  expect(await screen.findByText('Short summary.')).toBeTruthy();
  expect(screen.getByText('Summarise', { selector: '.ai-label' })).toBeTruthy();
  expect(JSON.stringify(model.requests[0]?.messages)).toContain('in one line');
});

it('shows a suggestion with its choices, and offers to open where it went', async () => {
  const vault = fakeVault({});
  const store = new SettingsStore(vault.ctx);
  await store.setKey('sk-ant-test');
  const model = scripted([
    reply([
      { type: 'text', text: 'One word was hard to read.' },
      { type: 'tool_use', id: 't1', name: 'give_answer', input: { note: 'x' } },
    ]),
  ]);
  const conversation = new Conversation(vault.ctx, store, model.send, NOW);
  const run = vi.fn(() => Promise.resolve('Daily/2026-11-28.md'));
  render(<AskPanel ctx={vault.ctx} conversation={conversation} page={null} />);
  act(() => {
    conversation.start({
      question: 'Make a note.',
      label: 'Make a lab note',
      edit: false,
      answer: {
        describe: 'the note',
        schema: { type: 'object', properties: {}, additionalProperties: false },
        use: () => ({
          preview: '## Bench notes\n\nFlipped **Drs-GFP**.',
          check: ['GFP?'],
          choices: [
            { label: 'Add to lab note', run },
            { label: 'Add as a new page', run: () => Promise.resolve(null) },
          ],
        }),
      },
    });
  });

  const suggestion = await screen.findByRole('region', { name: 'Suggestion' });
  expect(suggestion.textContent).toContain('Bench notes');
  expect(screen.getByText('Drs-GFP').tagName).toBe('STRONG');
  expect(screen.getByText('GFP?')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Add to lab note' }));
  expect(await screen.findByText(/Done: Add to lab note/)).toBeTruthy();
  expect(run).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Open it' }));
  expect(vault.opened.at(-1)).toBe('Daily/2026-11-28.md');
  // The saved conversation keeps the suggested note.
  const saved = vault.files.get(conversation.snapshot().page ?? '') ?? '';
  expect(saved).toContain('Flipped **Drs-GFP**.');
});

it('lets the person untick items before choosing, and passes on those ticked', async () => {
  const vault = fakeVault({});
  const store = new SettingsStore(vault.ctx);
  await store.setKey('sk-ant-test');
  const model = scripted([reply([{ type: 'tool_use', id: 't1', name: 'give_answer', input: {} }])]);
  const conversation = new Conversation(vault.ctx, store, model.send, NOW);
  const run = vi.fn<(chosen: number[]) => Promise<null>>(() => Promise.resolve(null));
  render(<AskPanel ctx={vault.ctx} conversation={conversation} page={null} />);
  act(() => {
    conversation.start({
      question: 'Claims?',
      label: 'Find claims and methods',
      edit: false,
      answer: {
        describe: 'claims',
        schema: { type: 'object', properties: {}, additionalProperties: false },
        use: () => ({
          preview: '- One\n- Two',
          pick: { label: 'Send these to the Evidence Shelf', items: ['One', 'Two'] },
          choices: [{ label: 'Send to the Evidence Shelf', run }],
        }),
      },
    });
  });
  const send = await screen.findByRole('button', { name: 'Send to the Evidence Shelf' });
  fireEvent.click(screen.getByRole('checkbox', { name: 'One' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Two' }));
  expect(send).toHaveProperty('disabled', true);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Two' }));
  fireEvent.click(send);
  await screen.findByText(/Done: Send to the Evidence Shelf/);
  expect(run).toHaveBeenCalledWith([1]);
});
