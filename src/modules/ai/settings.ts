/**
 * The assistant's settings. The API key belongs to this device and is kept in
 * its encrypted device storage. Everything else lives in the vault, so the
 * PC and the tablet share the model, the private folders and one monthly
 * spending total.
 */
import type { ModuleContext } from '@core/api';

export const MODELS = {
  'claude-opus-5-5': {
    label: 'Opus 5.5: best answers',
    /** US dollars per million tokens, for estimating spend. */
    input: 4,
    output: 20,
    cacheRead: 0.2,
  },
  'claude-sonnet-5-5': {
    label: 'Sonnet 5.5: quicker, about half the cost',
    input: 2,
    output: 10,
    cacheRead: 0.1,
  },
  'claude-haiku-5-5': {
    label: 'Haiku 5.5: quickest and cheapest',
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
  },
} as const;

export type ModelId = keyof typeof MODELS;

export interface AiSettings {
  model: ModelId;
  /** Top-level or nested vault folders the assistant never reads. */
  privateFolders: string[];
  /** US dollars a month; questions stop once it is reached. 0 means no limit. */
  monthlyLimit: number;
  /** Morgan makes changes when asked to, each with Undo, rather than only suggesting them. */
  makeChanges: boolean;
}

export const DEFAULT_SETTINGS: AiSettings = {
  model: 'claude-opus-5-5',
  privateFolders: [],
  monthlyLimit: 10,
  makeChanges: true,
};

/** Where conversations are saved, and a folder the assistant does not search. */
export const CONVERSATIONS_FOLDER = 'Morgan';

const SETTINGS_FILE = 'settings.json';
const SPEND_FILE = 'spend.json';
const KEY_NAME = 'api-key';

function isModel(value: unknown): value is ModelId {
  return typeof value === 'string' && value in MODELS;
}

/** Tidies a folder path: forward slashes, no leading or trailing slash. */
export function cleanFolder(folder: string): string {
  return folder
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .trim();
}

export function parseSettings(raw: unknown): AiSettings {
  if (raw === null || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
  const value = raw as Record<string, unknown>;
  const folders = Array.isArray(value.privateFolders)
    ? value.privateFolders.filter((f): f is string => typeof f === 'string').map(cleanFolder)
    : [];
  const limit = typeof value.monthlyLimit === 'number' ? value.monthlyLimit : NaN;
  return {
    model: isModel(value.model) ? value.model : DEFAULT_SETTINGS.model,
    privateFolders: [...new Set(folders.filter((f) => f !== ''))],
    monthlyLimit: Number.isFinite(limit) && limit >= 0 ? limit : DEFAULT_SETTINGS.monthlyLimit,
    makeChanges:
      typeof value.makeChanges === 'boolean' ? value.makeChanges : DEFAULT_SETTINGS.makeChanges,
  };
}

/** Whether `path` is inside one of the private folders. */
export function isPrivate(path: string, settings: AiSettings): boolean {
  const clean = cleanFolder(path).toLowerCase();
  return settings.privateFolders.some((folder) => {
    const f = folder.toLowerCase();
    return clean === f || clean.startsWith(`${f}/`);
  });
}

/** `2026-11` for the month `now` falls in. */
export function monthOf(now: Date): string {
  return `${String(now.getFullYear())}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

/** What a reply cost in US dollars, estimated from its token counts. */
export function costOf(model: ModelId, usage: Usage): number {
  const price = MODELS[model];
  const written = usage.cache_creation_input_tokens ?? 0;
  const read = usage.cache_read_input_tokens ?? 0;
  return (
    (usage.input_tokens * price.input +
      written * price.input * 1.25 +
      read * price.cacheRead +
      usage.output_tokens * price.output) /
    1_000_000
  );
}

export class SettingsStore {
  private settingsWrite: Promise<void> | null = null;
  private spendWrite: Promise<unknown> = Promise.resolve();
  /** The settings as last read or saved, for checks that cannot wait; null before the first read. */
  current: AiSettings | null = null;

  constructor(private readonly ctx: ModuleContext) {}

  async load(): Promise<AiSettings> {
    const pending = this.settingsWrite;
    await pending;
    const settings = parseSettings(await this.ctx.storage.read(SETTINGS_FILE));
    if (pending !== this.settingsWrite) return this.load();
    this.current = settings;
    return settings;
  }

  save(settings: AiSettings): Promise<void> {
    const clean = parseSettings(settings);
    this.current = clean;
    // Honour a privacy choice immediately, even if the vault write is still in flight.
    const previous = this.settingsWrite ?? Promise.resolve();
    this.settingsWrite = previous
      .catch(() => undefined)
      .then(() => this.ctx.storage.write(SETTINGS_FILE, clean));
    return this.settingsWrite;
  }

  async key(): Promise<string | null> {
    const key = await this.ctx.deviceStorage.read<string>(KEY_NAME);
    return typeof key === 'string' && key.trim() !== '' ? key.trim() : null;
  }

  async setKey(key: string | null): Promise<void> {
    if (key === null || key.trim() === '') await this.ctx.deviceStorage.remove(KEY_NAME);
    else await this.ctx.deviceStorage.write(KEY_NAME, key.trim());
  }

  /** US dollars spent this month, on every device that shares the vault. */
  async spent(now = new Date()): Promise<number> {
    const raw = await this.ctx.storage.read<{ month?: unknown; dollars?: unknown }>(SPEND_FILE);
    if (raw?.month !== monthOf(now) || typeof raw.dollars !== 'number') return 0;
    return raw.dollars;
  }

  /** Read current settings and recorded spend immediately before every model request. */
  async forRequest(now: Date): Promise<AiSettings> {
    await this.spendWrite;
    const spent = await this.spent(now);
    const settings = await this.load();
    if (settings.monthlyLimit > 0 && spent >= settings.monthlyLimit) {
      throw new Error(
        `This month's spend has reached $${settings.monthlyLimit.toFixed(2)}. Raise the limit in the Morgan settings to keep asking.`,
      );
    }
    return settings;
  }

  addSpend(dollars: number, now = new Date()): Promise<number> {
    // Chat and viva share a store and can finish requests at the same time.
    const write = this.spendWrite.then(async () => {
      const total = (await this.spent(now)) + dollars;
      await this.ctx.storage.write(SPEND_FILE, { month: monthOf(now), dollars: total });
      return total;
    });
    this.spendWrite = write.catch(() => undefined);
    return write;
  }
}
