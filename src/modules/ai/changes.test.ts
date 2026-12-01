// @vitest-environment node
import { replaceOnce, sameText } from './changes';
import { Conversation } from './conversation';
import { SettingsStore } from './settings';
import { fakeVault, reply, scripted } from './testing';

const NOW = () => new Date('2026-12-01T10:00:00');

async function withKey(vault: ReturnType<typeof fakeVault>, makeChanges = true) {
  const store = new SettingsStore(vault.ctx);
  await store.setKey('sk-ant-test');
  await store.save({ ...(await store.load()), makeChanges });
  return store;
}

const use = (id: string, name: string, input: Record<string, unknown>) => ({
  type: 'tool_use' as const,
  id,
  name,
  input,
});

describe('changing text on a page', () => {
  it('replaces text found exactly once, and says why otherwise', () => {
    expect(replaceOnce('- [ ] PCR\n- [ ] Gel', '- [ ] PCR', '- [x] PCR')).toBe(
      '- [x] PCR\n- [ ] Gel',
    );
    expect(() => replaceOnce('a b a', 'a', 'c')).toThrow('more than once');
    expect(() => replaceOnce('a b', 'z', 'c')).toThrow('not on the page');
    expect(sameText('a\n\nb ', 'a b')).toBe(true);
  });
});

describe('Morgan making changes when asked', () => {
  it('edits a page, keeps a copy first, shows the change and undoes it', async () => {
    const vault = fakeVault({ 'Lab/Tasks.md': '# Tasks\n\n- [ ] Run the PCR\n- [ ] Pour gels' });
    const model = scripted([
      reply([
        use('t1', 'edit_page', {
          path: 'Lab/Tasks.md',
          old_text: '- [ ] Run the PCR',
          new_text: '- [x] Run the PCR',
        }),
      ]),
      reply([{ type: 'text', text: 'Ticked off the PCR.' }]),
    ]);
    const chat = new Conversation(vault.ctx, await withKey(vault), model.send, NOW);
    await chat.ask('Tick off the PCR task', null);

    expect(vault.files.get('Lab/Tasks.md')).toContain('- [x] Run the PCR');
    expect(vault.snapshots).toEqual(['Lab/Tasks.md']);
    const change = chat.snapshot().turns[0]?.changes[0];
    expect(change).toMatchObject({ summary: 'Edited Tasks', path: 'Lab/Tasks.md', undo: 'ready' });
    expect(vault.files.get(chat.snapshot().page ?? '')).toContain('- Edited Tasks');

    await chat.undo(change?.id ?? '');
    expect(vault.files.get('Lab/Tasks.md')).toContain('- [ ] Run the PCR');
    expect(chat.snapshot().turns[0]?.changes[0]?.undo).toBe('done');
  });

  it('will not undo over edits made since, and says so', async () => {
    const vault = fakeVault({ 'Lab/Notes.md': 'Dose 1' });
    const model = scripted([
      reply([use('t1', 'append_to_page', { path: 'Lab/Notes.md', markdown: '\nDose 2' })]),
      reply([{ type: 'text', text: 'Added.' }]),
    ]);
    const chat = new Conversation(vault.ctx, await withKey(vault), model.send, NOW);
    await chat.ask('Add dose 2 to my notes', null);
    vault.files.set('Lab/Notes.md', 'Dose 1\nDose 2\nDose 3 typed by hand');
    const id = chat.snapshot().turns[0]?.changes[0]?.id ?? '';
    await chat.undo(id);
    expect(vault.files.get('Lab/Notes.md')).toContain('Dose 3 typed by hand');
    expect(chat.snapshot().turns[0]?.changes[0]).toMatchObject({
      undo: 'ready',
      problem: expect.stringContaining('changed since') as unknown,
    });
  });

  it('creates, renames and moves pages in order, and undoes each', async () => {
    const vault = fakeVault({ 'Lab/Old name.md': 'x', 'Archive/Keep.md': 'y' });
    const model = scripted([
      reply([
        use('t1', 'create_page', { folder: 'Meetings', title: 'Lab meeting', markdown: 'Agenda' }),
        use('t2', 'rename_item', { path: 'Lab/Old name.md', title: 'New name' }),
        use('t3', 'move_item', { path: 'Lab/New name.md', folder: 'Archive' }),
      ]),
      reply([{ type: 'text', text: 'Done.' }]),
    ]);
    const chat = new Conversation(vault.ctx, await withKey(vault), model.send, NOW);
    await chat.ask('Make a meeting page, rename the old note and file it', null);

    expect(vault.files.get('Meetings/Lab meeting.md')).toContain('Agenda');
    expect(vault.files.has('Archive/New name.md')).toBe(true);
    const changes = chat.snapshot().turns[0]?.changes ?? [];
    expect(changes.map((c) => c.summary)).toEqual([
      'Created Lab meeting',
      'Renamed Old name to New name',
      'Moved New name to Archive',
    ]);
    for (const c of [...changes].reverse()) await chat.undo(c.id);
    expect(vault.files.has('Lab/Old name.md')).toBe(true);
    expect(vault.recycled).toEqual(['Meetings/Lab meeting.md']);
  });

  it('updates a record and puts the old values back', async () => {
    const vault = fakeVault({ 'Meetings/Lab.meeting.yaml': 'title: Lab\nstatus: planned' });
    const model = scripted([
      reply([
        use('t1', 'set_record_fields', {
          path: 'Meetings/Lab.meeting.yaml',
          fields: { status: 'done', room: 'B12' },
        }),
      ]),
      reply([{ type: 'text', text: 'Updated.' }]),
    ]);
    const chat = new Conversation(vault.ctx, await withKey(vault), model.send, NOW);
    await chat.ask('Mark the lab meeting done, in room B12', null);
    expect(vault.files.get('Meetings/Lab.meeting.yaml')).toBe(
      'title: Lab\nstatus: done\nroom: B12',
    );
    await chat.undo(chat.snapshot().turns[0]?.changes[0]?.id ?? '');
    expect(vault.files.get('Meetings/Lab.meeting.yaml')).toBe('title: Lab\nstatus: planned');
  });

  it('never changes a private folder', async () => {
    const vault = fakeVault({ 'Diary/Me.md': 'secret' });
    const store = await withKey(vault);
    await store.save({ ...(await store.load()), privateFolders: ['Diary'] });
    const model = scripted([
      reply([use('t1', 'append_to_page', { path: 'Diary/Me.md', markdown: 'more' })]),
      reply([{ type: 'text', text: 'I could not.' }]),
    ]);
    const chat = new Conversation(vault.ctx, store, model.send, NOW);
    await chat.ask('Add to my diary', null);
    expect(vault.files.get('Diary/Me.md')).toBe('secret');
    expect(chat.snapshot().turns[0]?.changes).toEqual([]);
    expect(JSON.stringify(model.requests[1]?.messages.at(-1))).toContain('private');
  });

  it('offers no changing tools when changes are switched off', async () => {
    const vault = fakeVault({});
    const model = scripted([reply([{ type: 'text', text: 'Here is what I suggest.' }])]);
    const chat = new Conversation(vault.ctx, await withKey(vault, false), model.send, NOW);
    await chat.ask('Tidy my notes', null);
    const names = (model.requests[0]?.tools ?? []).map((t) => ('name' in t ? t.name : ''));
    expect(names).toContain('search');
    expect(names).not.toContain('edit_page');
  });
});
