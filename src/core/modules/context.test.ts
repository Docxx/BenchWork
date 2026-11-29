// @vitest-environment node
import { MemoryAdapter } from '../platform/memory';
import { createContributions } from './contributions';
import { createModuleContext } from './context';
import { manifest, quietLogger } from './testModules';

async function setup() {
  const platform = new MemoryAdapter({ folders: { 'C:/Vault': { '.benchwork': null } } });
  await platform.setVaultRoot('C:/Vault');
  const contributions = createContributions();
  const handle = createModuleContext(manifest('hello'), {
    platform,
    device: 'desktop',
    contributions,
    logger: quietLogger,
  });
  return { platform, contributions, handle, ctx: handle.ctx };
}

describe('module context', () => {
  it('publishes PDF reading actions and removes them when the provider is disabled', async () => {
    const { ctx, handle } = await setup();
    const listener = vi.fn();
    ctx.reading.subscribe(listener);
    ctx.reading.register({ id: 'hello.capture', title: 'Capture', run: () => undefined });
    expect(ctx.reading.actions()).toHaveLength(1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(() => ctx.reading.register({ id: 'wrong', title: 'x', run: () => undefined })).toThrow(
      'must start',
    );
    handle.dispose();
    expect(ctx.reading.actions()).toHaveLength(0);
  });
  it('adds and removes sidebar panels', async () => {
    const { contributions, ctx } = await setup();
    const panel = ctx.views.registerSidebarPanel({
      id: 'hello.panel',
      title: 'Hello',
      render: () => 'Hi',
    });
    expect(contributions.getState().panels.map((p) => [p.id, p.moduleId])).toEqual([
      ['hello.panel', 'hello'],
    ]);
    panel.dispose();
    panel.dispose();
    expect(contributions.getState().panels).toEqual([]);
  });

  it('insists panel ids start with the module id', async () => {
    const { ctx } = await setup();
    expect(() =>
      ctx.views.registerSidebarPanel({ id: 'panel', title: 'x', render: () => null }),
    ).toThrow("must start with 'hello.'");
    ctx.views.registerSidebarPanel({ id: 'hello.a', title: 'x', render: () => null });
    expect(() =>
      ctx.views.registerSidebarPanel({ id: 'hello.a', title: 'x', render: () => null }),
    ).toThrow('already registered');
  });

  it('cleans up everything, newest first, and survives a failing clean-up', async () => {
    const { contributions, handle, ctx } = await setup();
    const order: string[] = [];
    ctx.onDispose(() => order.push('first'));
    ctx.views.registerSidebarPanel({ id: 'hello.panel', title: 'Hello', render: () => null });
    ctx.onDispose(() => {
      throw new Error('boom');
    });
    ctx.onDispose(() => order.push('last'));

    handle.dispose();
    handle.dispose();
    expect(order).toEqual(['last', 'first']);
    expect(contributions.getState().panels).toEqual([]);
  });

  it('refuses registrations after switch-off', async () => {
    const { handle, ctx } = await setup();
    handle.dispose();
    expect(() => {
      ctx.onDispose(() => undefined);
    }).toThrow('switched off');
  });

  it('stores JSON only in .benchwork/modules/<id>/', async () => {
    const { platform, ctx } = await setup();
    expect(await ctx.storage.read('state.json')).toBeNull();
    await ctx.storage.write('state.json', { count: 2 });
    expect(await ctx.storage.read('state.json')).toEqual({ count: 2 });
    expect(Object.keys(platform.snapshot())).toEqual([
      '.benchwork',
      '.benchwork/modules',
      '.benchwork/modules/hello',
      '.benchwork/modules/hello/state.json',
    ]);
  });

  it('rejects storage names that are paths', async () => {
    const { ctx } = await setup();
    for (const name of ['../escape.json', 'sub/state.json', '', '../../notes.md']) {
      await expect(ctx.storage.write(name, {})).rejects.toThrow();
    }
  });
});

describe('module context: Phase 2 extension points', () => {
  it('adds page types, commands and file handlers, and removes them on switch-off', async () => {
    const { contributions, ctx, handle } = await setup();
    ctx.pageTypes.register({ type: 'experiment', name: 'Experiment', fields: [] });
    ctx.commands.register({ id: 'hello.go', title: 'Go', run: () => undefined });
    ctx.files.register({
      id: 'hello.viewer',
      extensions: ['.Dataset.yaml'],
      name: 'Dataset',
      render: () => null,
    });
    const state = contributions.getState();
    expect(state.pageTypes.map((t) => [t.type, t.moduleId])).toEqual([['experiment', 'hello']]);
    expect(state.commands.map((c) => c.id)).toEqual(['hello.go']);
    expect(state.fileHandlers.map((h) => h.extensions)).toEqual([['.dataset.yaml']]);

    handle.dispose();
    expect(contributions.getState()).toMatchObject({
      pageTypes: [],
      commands: [],
      fileHandlers: [],
    });
  });

  it('refuses clashes and names it cannot use', async () => {
    const { ctx } = await setup();
    ctx.pageTypes.register({ type: 'experiment', name: 'Experiment', fields: [] });
    expect(() => ctx.pageTypes.register({ type: 'experiment', name: 'Again', fields: [] })).toThrow(
      'already registered',
    );
    expect(() => ctx.pageTypes.register({ type: 'page', name: 'Page', fields: [] })).toThrow();
    expect(() => ctx.pageTypes.register({ type: 'Big Type', name: 'Big', fields: [] })).toThrow();
    expect(() => ctx.commands.register({ id: 'go', title: 'Go', run: () => undefined })).toThrow(
      "must start with 'hello.'",
    );
    for (const extensions of [['.md'], ['csv'], ['.a b']]) {
      expect(() =>
        ctx.files.register({ id: 'hello.x', extensions, name: 'X', render: () => null }),
      ).toThrow();
    }
  });

  it('reads and writes vault files, with no way to delete them', async () => {
    const { platform, ctx } = await setup();
    await ctx.vault.ensureDir('Lab/Data');
    await ctx.vault.createNew('Lab/Data/a.dataset.yaml', 'id: 1\n');
    await expect(ctx.vault.createNew('Lab/Data/a.dataset.yaml', 'x')).rejects.toThrow();
    await ctx.vault.writeText('Lab/Data/a.dataset.yaml', 'id: 2\n');
    expect(await ctx.vault.readText('Lab/Data/a.dataset.yaml')).toBe('id: 2\n');
    expect(await ctx.vault.freeName('Lab/Data', 'a', '.dataset.yaml')).toBe('a 2.dataset.yaml');
    expect(await ctx.vault.hashFile('Lab/Data/a.dataset.yaml')).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.keys(ctx.vault)).not.toContain('trash');
    expect(platform.snapshot()['Lab/Data/a.dataset.yaml']).toBe('id: 2\n');
  });

  it('creates, reads and updates records, keeping comments', async () => {
    const { platform, ctx } = await setup();
    await ctx.vault.ensureDir('Data');
    const path = await ctx.vault.createRecord('Data', 'day7', 'dataset', { files: [] });
    expect(path).toBe('Data/day7.dataset.yaml');
    expect(await ctx.vault.createRecord('Data', 'day7', 'dataset', {})).toBe(
      'Data/day7 2.dataset.yaml',
    );
    const { data, error } = await ctx.vault.readRecord(path);
    expect(error).toBeNull();
    expect(Object.keys(data)).toEqual(['id', 'created', 'files']);

    await platform.writeTextAtomic(path, `# Day 7\n${platform.snapshot()[path] ?? ''}`);
    await ctx.vault.updateRecord(path, { instrument: 'Camera 2', files: null });
    const text = platform.snapshot()[path] ?? '';
    expect(text.startsWith('# Day 7\n')).toBe(true);
    expect((await ctx.vault.readRecord(path)).data).toMatchObject({ instrument: 'Camera 2' });
    expect((await ctx.vault.readRecord(path)).data).not.toHaveProperty('files');
    await expect(ctx.vault.createRecord('Data', 'x', 'Bad Kind', {})).rejects.toThrow();
  });

  it('stops watching when switched off', async () => {
    const { ctx, handle } = await setup();
    const seen: string[][] = [];
    ctx.vault.watch((change) => seen.push(change.paths));
    await ctx.vault.writeText('a.md', 'x');
    await new Promise((resolve) => setTimeout(resolve, 5));
    handle.dispose();
    await ctx.vault.writeText('b.md', 'x').catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(seen).toEqual([['a.md']]);
  });

  it('says so when the app is not connected yet', async () => {
    const { ctx } = await setup();
    await expect(Promise.resolve().then(() => ctx.app.items())).rejects.toThrow('not ready');
  });
  it('keeps device JSON separate from vault files and refuses private storage paths', async () => {
    const { ctx, platform } = await setup();
    await ctx.deviceStorage.write('account.json', { token: 'test-only' });
    expect(await ctx.deviceStorage.read('account.json')).toEqual({ token: 'test-only' });
    expect(await platform.exists('.benchwork/modules/hello/account.json')).toBe(false);
    await expect(ctx.deviceStorage.read('../account.json')).rejects.toThrow('plain storage');
    await ctx.deviceStorage.remove('account.json');
    expect(await ctx.deviceStorage.read('account.json')).toBeNull();
  });
  it('requires declared Microsoft hosts for authenticated module requests', async () => {
    const { ctx, platform } = await setup();
    const handler = vi.fn();
    platform.httpHandler = handler;
    await expect(
      ctx.web.request({ url: 'https://graph.microsoft.com/v1.0/me', method: 'GET' }),
    ).rejects.toThrow('not allowed');
    expect(handler).not.toHaveBeenCalled();
  });
});

describe('module context for the assistant', () => {
  it('searches the vault index, with plain snippets', async () => {
    const { platform, ctx } = await setup();
    await platform.index.open();
    await platform.index.apply(
      [
        {
          path: 'Lab/Toll readout.md',
          id: null,
          title: 'Toll readout',
          type: '',
          created: null,
          modified: null,
          mtime: null,
          size: 0,
          tags: [],
          links: [],
          body: 'We chose Drs-GFP as the Toll readout.',
        },
      ],
      [],
    );
    const hits = await ctx.search.query('readout');
    expect(hits.map((h) => h.path)).toEqual(['Lab/Toll readout.md']);
    expect(hits[0]?.snippet).not.toMatch(/[\u0002\u0003]/);
    expect(await ctx.search.query('   ')).toEqual([]);
  });

  it('collects assistant tools from modules and drops them when one is switched off', async () => {
    const { ctx, handle } = await setup();
    const tool = {
      id: 'hello.find',
      title: 'Find',
      description: 'Finds things',
      input: { query: { type: 'string' as const } },
      run: () => Promise.resolve({ text: 'found' }),
    };
    ctx.assistant.register(tool);
    expect(ctx.assistant.tools().map((t) => t.id)).toEqual(['hello.find']);
    expect(() => ctx.assistant.register(tool)).toThrow('already registered');
    expect(() => ctx.assistant.register({ ...tool, id: 'other.find' })).toThrow('must start');
    expect(() => ctx.assistant.register({ ...tool, id: 'hello.has space' })).toThrow('may only');
    handle.dispose();
    expect(ctx.assistant.tools()).toEqual([]);
  });

  it('shows actions only while a module answers them, and hands their question over', async () => {
    const platform = new MemoryAdapter({ folders: { 'C:/Vault': { '.benchwork': null } } });
    const contributions = createContributions();
    const deps = { platform, device: 'desktop' as const, contributions, logger: quietLogger };
    const asker = createModuleContext(manifest('notes'), deps);
    const answerer = createModuleContext(manifest('ai'), deps);
    const changed = vi.fn();
    asker.ctx.assistant.subscribe(changed);

    asker.ctx.assistant.action({
      id: 'notes.summarise',
      label: 'Summarise',
      where: 'page',
      shows: (target) => target.path.endsWith('.md'),
      ask: (target) => ({ question: `Summarise ${target.path}` }),
    });
    expect(() =>
      asker.ctx.assistant.action({
        id: 'other.x',
        label: 'X',
        where: 'page',
        ask: () => ({ question: '' }),
      }),
    ).toThrow('must start');
    // No module answers yet, so nothing shows and nothing runs.
    expect(asker.ctx.assistant.actions('page', { path: 'A.md' })).toEqual([]);
    expect(asker.ctx.assistant.name()).toBeNull();
    await expect(asker.ctx.assistant.run('notes.summarise', { path: 'A.md' })).rejects.toThrow(
      'Switch on',
    );

    const run = vi.fn(() => Promise.resolve());
    answerer.ctx.assistant.handle({ id: 'ai.actions', name: 'Morgan', run });
    expect(() => answerer.ctx.assistant.handle({ id: 'ai.second', name: 'Two', run })).toThrow(
      'already registered',
    );
    expect(asker.ctx.assistant.name()).toBe('Morgan');
    expect(asker.ctx.assistant.actions('page', { path: 'A.md' }).map((a) => a.id)).toEqual([
      'notes.summarise',
    ]);
    expect(asker.ctx.assistant.actions('page', { path: 'A.pdf' })).toEqual([]);
    expect(asker.ctx.assistant.actions('ink', { path: 'A.md' })).toEqual([]);

    await asker.ctx.assistant.run('notes.summarise', { path: 'A.md' }, { edit: true });
    expect(run).toHaveBeenCalledWith({
      question: 'Summarise A.md',
      label: 'Summarise',
      edit: true,
    });

    // Switching the answering module off hides the action again, and no file changes.
    answerer.dispose();
    expect(asker.ctx.assistant.actions('page', { path: 'A.md' })).toEqual([]);
    expect(changed).toHaveBeenCalledTimes(3);
  });

  it('always lets the person finish the question of a type-first option', async () => {
    const platform = new MemoryAdapter({ folders: { 'C:/Vault': { '.benchwork': null } } });
    const deps = {
      platform,
      device: 'desktop' as const,
      contributions: createContributions(),
      logger: quietLogger,
    };
    const asker = createModuleContext(manifest('notes'), deps);
    const answerer = createModuleContext(manifest('ai'), deps);
    const run = vi.fn(() => Promise.resolve());
    answerer.ctx.assistant.handle({ id: 'ai.actions', name: 'Morgan', run });
    asker.ctx.assistant.action({
      id: 'notes.draft',
      label: 'Draft…',
      where: 'page',
      typeFirst: true,
      ask: () => ({ question: 'Draft ' }),
    });
    await asker.ctx.assistant.run('notes.draft', { path: 'A.md' });
    expect(run).toHaveBeenCalledWith({ question: 'Draft ', label: 'Draft…', edit: true });
  });

  it('offers nothing on a file the assistant may not read, and refuses to run on it', async () => {
    const platform = new MemoryAdapter({ folders: { 'C:/Vault': { '.benchwork': null } } });
    const deps = {
      platform,
      device: 'desktop' as const,
      contributions: createContributions(),
      logger: quietLogger,
    };
    const asker = createModuleContext(manifest('notes'), deps);
    const answerer = createModuleContext(manifest('ai'), deps);
    const run = vi.fn(() => Promise.resolve());
    const ask = vi.fn(() => ({ question: 'Summarise' }));
    asker.ctx.assistant.action({ id: 'notes.sum', label: 'Summarise', where: 'page', ask });
    // With no assistant on, everything counts as readable, as nothing is sent.
    expect(asker.ctx.assistant.readable('Private/A.md')).toBe(true);
    answerer.ctx.assistant.handle({
      id: 'ai.actions',
      name: 'Morgan',
      run,
      readable: (path) => !path.startsWith('Private/'),
    });
    expect(asker.ctx.assistant.readable('Private/A.md')).toBe(false);
    expect(asker.ctx.assistant.readable('Lab/A.md')).toBe(true);
    expect(asker.ctx.assistant.actions('page', { path: 'Private/A.md' })).toEqual([]);
    expect(asker.ctx.assistant.actions('page', { path: 'Lab/A.md' })).toHaveLength(1);
    await expect(asker.ctx.assistant.run('notes.sum', { path: 'Private/A.md' })).rejects.toThrow(
      'Morgan cannot read files in private folders.',
    );
    // Refused before the question is even built.
    expect(ask).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  it("brings only the module's own registered widgets into view", async () => {
    const { ctx } = await setup();
    ctx.views.registerWidget({ id: 'hello.panel', title: 'Hello', render: () => null });
    await expect(ctx.views.showWidget('other.panel')).rejects.toThrow('must start');
    await expect(ctx.views.showWidget('hello.missing')).rejects.toThrow('No widget');
  });

  it('fetches only from the sites in the manifest, over https', async () => {
    const platform = new MemoryAdapter({ folders: { 'C:/Vault': { '.benchwork': null } } });
    const { ctx } = createModuleContext(manifest('hello', { network: ['api.example.com'] }), {
      platform,
      device: 'desktop',
      contributions: createContributions(),
      logger: quietLogger,
    });
    const real = globalThis.fetch;
    const fake = vi.fn<typeof fetch>(() => Promise.resolve(new Response('ok')));
    globalThis.fetch = fake;
    try {
      expect(await (await ctx.web.fetch('https://api.example.com/v1/x')).text()).toBe('ok');
      await expect(ctx.web.fetch('https://evil.example.com/')).rejects.toThrow('evil.example.com');
      await expect(ctx.web.fetch('http://api.example.com/')).rejects.toThrow();
      await expect(ctx.web.fetch('https://api.example.com:8443/')).rejects.toThrow();
      expect(fake).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = real;
    }
  });
});
