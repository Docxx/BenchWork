/**
 * A pretend vault and a pretend model for the assistant's tests. No network:
 * the model's replies are written out in each test.
 */
import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { AssistantToolSpec, ModuleContext, VaultItem } from '@core/api';
import type { Request, Send } from './conversation';

export interface FakeVault {
  files: Map<string, string>;
  stored: Map<string, unknown>;
  device: Map<string, unknown>;
  ctx: ModuleContext;
  inserted: string[];
  opened: string[];
  /** Paths the person agreed to recycle. */
  recycled: string[];
  /** Copies kept before changes, by path. */
  snapshots: string[];
}

export function fakeVault(
  files: Record<string, string>,
  options: { items?: VaultItem[]; tools?: AssistantToolSpec[] } = {},
): FakeVault {
  const vault = new Map(Object.entries(files));
  const stored = new Map<string, unknown>();
  const device = new Map<string, unknown>();
  const inserted: string[] = [];
  const opened: string[] = [];
  const recycled: string[] = [];
  const snapshots: string[] = [];
  const move = (from: string, to: string) => {
    for (const [path, text] of [...vault.entries()]) {
      if (path === from || path.startsWith(`${from}/`)) {
        vault.delete(path);
        vault.set(to + path.slice(from.length), text);
      }
    }
  };
  const ctx = {
    search: {
      query: (query: string) => {
        const words = query.toLowerCase().split(/\s+/).filter(Boolean);
        return Promise.resolve(
          [...vault.entries()]
            .filter(([, text]) => words.some((w) => text.toLowerCase().includes(w)))
            .map(([path, text]) => ({
              path,
              title: path.split('/').pop()?.replace(/\.md$/, '') ?? path,
              snippet: text.slice(0, 80),
            })),
        );
      },
    },
    assistant: {
      tools: () => options.tools ?? [],
      register: () => ({ dispose: () => undefined }),
      readable: (path: string) => !path.startsWith('Private/'),
    },
    vault: {
      exists: (path: string) => Promise.resolve(vault.has(path)),
      readText: (path: string) => {
        const text = vault.get(path);
        return text === undefined ? Promise.reject(new Error('missing')) : Promise.resolve(text);
      },
      readBytes: (path: string) => {
        const text = vault.get(path);
        return text === undefined
          ? Promise.reject(new Error('missing'))
          : Promise.resolve(new TextEncoder().encode(text));
      },
      writeText: (path: string, text: string) => {
        vault.set(path, text);
        return Promise.resolve();
      },
      createNew: (path: string, text: string) => {
        if (vault.has(path)) return Promise.reject(new Error('File already exists.'));
        vault.set(path, text);
        return Promise.resolve();
      },
      ensureDir: () => Promise.resolve(),
      keepSnapshot: (path: string) => {
        snapshots.push(path);
        return Promise.resolve();
      },
      // Records here are flat `key: value` lines, enough for the tests.
      readRecord: (path: string) => {
        const text = vault.get(path);
        if (text === undefined) return Promise.resolve({ data: {}, error: 'missing' });
        const data: Record<string, unknown> = {};
        for (const line of text.split('\n')) {
          const m = /^([\w-]+): (.*)$/.exec(line);
          if (m?.[1] !== undefined) data[m[1]] = m[2];
        }
        return Promise.resolve({ data, error: null });
      },
      updateRecord: (path: string, changes: Record<string, unknown>) => {
        const lines = (vault.get(path) ?? '').split('\n').filter(Boolean);
        for (const [key, value] of Object.entries(changes)) {
          const i = lines.findIndex((l) => l.startsWith(`${key}: `));
          if (value === null) {
            if (i >= 0) lines.splice(i, 1);
          } else if (i >= 0) lines[i] = `${key}: ${JSON.stringify(value).replace(/^"|"$/g, '')}`;
          else lines.push(`${key}: ${JSON.stringify(value).replace(/^"|"$/g, '')}`);
        }
        vault.set(path, lines.join('\n'));
        return Promise.resolve();
      },
      // Like the real one: a free file name in `folder`, without the folder.
      freeName: (folder: string, base: string, ext: string) => {
        let name = `${base}${ext}`;
        for (let n = 2; vault.has(`${folder}/${name}`); n += 1) name = `${base} ${String(n)}${ext}`;
        return Promise.resolve(name);
      },
      listDir: () =>
        Promise.resolve(
          [...new Set([...vault.keys()].map((p) => p.split('/')[0] ?? ''))].map((name) => ({
            name,
            path: name,
            isDir: true,
            size: 0,
            modified: null,
          })),
        ),
    },
    app: {
      changePage: (path: string, change: (text: string) => string) => {
        const current = vault.get(path);
        if (current === undefined) return Promise.reject(new Error('Page is missing.'));
        try {
          vault.set(path, change(current));
        } catch (err) {
          return Promise.reject(err instanceof Error ? err : new Error(String(err)));
        }
        return Promise.resolve();
      },
      createPage: (folder: string, title: string, _type?: string, content?: { body?: string }) => {
        const path = `${folder}/${title}.md`;
        if (vault.has(path)) return Promise.resolve(null);
        vault.set(path, `# ${title}\n\n${content?.body ?? ''}`);
        return Promise.resolve(path);
      },
      createFolder: (folder: string, title: string) =>
        Promise.resolve(folder ? `${folder}/${title}` : title),
      renameItem: (path: string, title: string) => {
        const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
        const to = `${folder ? folder + '/' : ''}${title}${path.endsWith('.md') ? '.md' : ''}`;
        move(path, to);
        return Promise.resolve(to);
      },
      moveItem: (path: string, folder: string) => {
        const to = `${folder ? folder + '/' : ''}${path.split('/').pop() ?? path}`;
        move(path, to);
        return Promise.resolve(to);
      },
      askToRecycle: ({ path }: { path: string }) => {
        recycled.push(path);
        vault.delete(path);
        return Promise.resolve(true);
      },
      appendToPage: (path: string, markdown: string) => {
        const current = vault.get(path);
        if (current === undefined) return Promise.reject(new Error('Page is missing.'));
        vault.set(path, current + markdown);
        return Promise.resolve();
      },
      items: () => Promise.resolve(options.items ?? []),
      linksTo: () => Promise.resolve([]),
      linkTarget: (path: string) => Promise.resolve(path.replace(/\.md$/, '')),
      open: (path: string) => {
        opened.push(path);
        return Promise.resolve();
      },
      insertText: (text: string) => {
        inserted.push(text);
        return true;
      },
      notify: () => undefined,
    },
    storage: {
      read: (name: string) => Promise.resolve(stored.get(name) ?? null),
      write: (name: string, data: unknown) => {
        stored.set(name, JSON.parse(JSON.stringify(data)));
        return Promise.resolve();
      },
    },
    deviceStorage: {
      read: (name: string) => Promise.resolve(device.get(name) ?? null),
      write: (name: string, data: unknown) => {
        device.set(name, data);
        return Promise.resolve();
      },
      remove: (name: string) => {
        device.delete(name);
        return Promise.resolve();
      },
    },
  } as unknown as ModuleContext;
  return { files: vault, stored, device, ctx, inserted, opened, recycled, snapshots };
}

type Block =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> };

/** A reply from the pretend model. */
export function reply(blocks: Block[], stop: BetaMessage['stop_reason'] = 'end_turn'): BetaMessage {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-5-5',
    content: blocks,
    stop_reason: blocks.some((b) => b.type === 'tool_use') ? 'tool_use' : stop,
    stop_sequence: null,
    usage: {
      input_tokens: 1000,
      output_tokens: 200,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    },
  } as unknown as BetaMessage;
}

/** A pretend model that gives these replies in turn, keeping every request it was sent. */
export function scripted(replies: BetaMessage[]): {
  send: (key: string) => Send;
  requests: Request[];
  keys: string[];
} {
  const requests: Request[] = [];
  const keys: string[] = [];
  let next = 0;
  return {
    requests,
    keys,
    send: (key) => (request, onText) => {
      keys.push(key);
      // The loop keeps adding to one history, so keep a copy as sent.
      requests.push(JSON.parse(JSON.stringify(request)) as Request);
      const message = replies[next];
      next += 1;
      if (!message) return Promise.reject(new Error('The pretend model has no more replies'));
      for (const block of message.content) if (block.type === 'text') onText(block.text);
      return Promise.resolve(message);
    },
  };
}
