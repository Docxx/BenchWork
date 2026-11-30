import type { ModuleContext } from '@core/api';
import { parseLibrary, type Reference } from './library';
import { saveReferencePdf } from './ReferenceDownload';
import type { LibraryState } from './state';
import {
  checkKey,
  readLibraryFile,
  syncLibrary,
  ZOTERO_API,
  ZOTERO_LIBRARY,
  type ZoteroLibraryFile,
  type ZoteroAccount,
} from './zoteroWeb';

/** In this device's secure storage only; never in the vault. */
const ACCOUNT = 'zotero-account';
/** Opening the library again within this time does not sync again. */
const QUIET_MS = 2 * 60 * 1000;

export interface ZoteroStatus {
  /** Whose account this device is connected to, or null. */
  account: { userId: string; username: string } | null;
  syncing: boolean;
  /** When this device last synced, in ms. */
  lastSynced: number | null;
  error: string | null;
  pdfStatus: string;
}

/**
 * This device's connection to a Zotero account. Syncing writes the vault
 * copy, which then syncs with the vault, so a device without a key still
 * sees the library another device fetched.
 */
export class ZoteroConnection {
  private status: ZoteroStatus = {
    account: null,
    syncing: false,
    lastSynced: null,
    error: null,
    pdfStatus: '',
  };
  private account: ZoteroAccount | null = null;
  private readonly listeners = new Set<() => void>();
  private running: Promise<void> | null = null;

  constructor(
    private readonly ctx: ModuleContext,
    private readonly library: LibraryState,
  ) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly current = (): ZoteroStatus => this.status;

  private set(next: Partial<ZoteroStatus>): void {
    this.status = { ...this.status, ...next };
    for (const listener of this.listeners) listener();
  }

  private readonly loaded: Promise<void> = Promise.resolve().then(async () => {
    const saved = await this.ctx.deviceStorage.read<ZoteroAccount>(ACCOUNT).catch(() => null);
    if (!this.disposed && saved?.key && saved.userId) {
      this.account = saved;
      this.set({ account: { userId: saved.userId, username: saved.username } });
    }
  });

  /** Checks the key, remembers it on this device, syncs, and reads the library from Zotero. */
  async connect(key: string): Promise<void> {
    await this.loaded;
    this.set({ error: null });
    try {
      const account = await checkKey((u) => this.ctx.web.getText(u), key);
      await this.ctx.deviceStorage.write(ACCOUNT, account);
      this.account = account;
      this.set({ account: { userId: account.userId, username: account.username } });
    } catch (err) {
      this.set({ error: err instanceof Error ? err.message : String(err) });
      throw err;
    }
    await this.sync(true);
  }

  /** Forgets the key on this device and goes back to the Better BibTeX file. The vault copy stays. */
  async disconnect(): Promise<void> {
    await this.loaded;
    this.account = null;
    await this.running;
    await this.ctx.deviceStorage.remove(ACCOUNT);
    this.set({ account: null, error: null, lastSynced: null, pdfStatus: '' });
    await this.library.useZotero(false);
  }

  /** Syncs unless this device synced in the last two minutes. */
  async syncIfStale(): Promise<void> {
    await this.loaded;
    const last = this.status.lastSynced;
    if (this.account && (last === null || Date.now() - last > QUIET_MS)) await this.sync();
  }

  /** Fetches what changed in Zotero and updates the vault copy. One at a time. */
  async sync(activateLibrary = false): Promise<void> {
    await this.loaded;
    if (!this.account) return;
    if (this.running) return this.running;
    this.running = this.run(this.account, activateLibrary).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  dispose(): void {
    this.account = null;
    this.disposed = true;
  }
  private disposed = false;
  private isCurrent(account: ZoteroAccount) {
    return this.account === account && !this.disposed;
  }
  private async importPdfs(
    account: ZoteroAccount,
    library: ZoteroLibraryFile,
    refs: Iterable<Reference>,
  ) {
    const parents = new Map([...refs].map((ref) => [ref.zoteroKey, ref]));
    const attachments = (library.attachments ?? []).filter((a) => parents.has(a.parent));
    if (!attachments.length) return;
    const receiptFile = 'zotero-pdfs-' + account.userId + '.json';
    const receipts =
      (await this.ctx.storage.read<
        Record<string, { stamp: string; path: string; citekey: string }>
      >(receiptFile)) ?? {};
    let saved = 0;
    let failed = 0;
    let checked = 0;
    for (const attachment of attachments) {
      if (!this.isCurrent(account)) return;
      const ref = parents.get(attachment.parent);
      if (!ref) continue;
      checked++;
      const previous = receipts[attachment.key];
      if (
        previous?.stamp === attachment.stamp &&
        previous.citekey === ref.key &&
        (await this.ctx.vault.exists(previous.path))
      )
        continue;
      this.set({
        pdfStatus:
          'Importing Zotero PDF ' +
          String(checked) +
          ' of ' +
          String(attachments.length) +
          ' · ' +
          attachment.filename,
      });
      try {
        const url =
          ZOTERO_API +
          '/users/' +
          encodeURIComponent(account.userId) +
          '/items/' +
          encodeURIComponent(attachment.key) +
          '/file';
        const bytes = await this.ctx.files.downloadPaper(url, account.key);
        if (!this.isCurrent(account)) return;
        const path = await saveReferencePdf(this.ctx, ref, bytes, attachment.filename);
        receipts[attachment.key] = { stamp: attachment.stamp, path, citekey: ref.key };
        await this.ctx.storage.write(receiptFile, receipts);
        saved++;
      } catch {
        failed++;
      }
    }
    this.set({
      pdfStatus: failed
        ? String(saved) +
          ' PDFs imported. ' +
          String(failed) +
          ' unavailable; check Zotero file access and sync again to retry.'
        : saved
          ? String(saved) + (saved === 1 ? ' PDF imported' : ' PDFs imported') + ' from Zotero.'
          : 'Attached PDFs are up to date.',
    });
  }
  private async run(account: ZoteroAccount, activateLibrary: boolean): Promise<void> {
    const { vault } = this.ctx;
    this.set({ syncing: true, error: null, pdfStatus: '' });
    try {
      const read = async (path: string) =>
        (await vault.exists(path)) ? vault.readText(path) : null;
      const previous = readLibraryFile(await read(ZOTERO_LIBRARY));
      const fileText = await read(this.library.current().filePath).catch(() => null);
      const fallback = fileText === null ? [] : parseLibrary(fileText).refs.values();
      const next = await syncLibrary((u) => this.ctx.web.getText(u), account, previous, fallback);
      if (!this.isCurrent(account)) return;
      const unchanged =
        previous && JSON.stringify({ ...previous, synced: next.synced }) === JSON.stringify(next);
      const text = JSON.stringify(next, null, 1) + '\n';
      if (!unchanged) {
        if (await vault.exists(ZOTERO_LIBRARY)) await vault.writeText(ZOTERO_LIBRARY, text);
        else {
          await vault.ensureDir('references');
          await vault.createNew(ZOTERO_LIBRARY, text);
        }
      }
      if (!this.isCurrent(account)) return;
      if (activateLibrary) await this.library.useZotero(true);
      else if (this.library.current().zotero && !unchanged) await this.library.load();
      this.set({ lastSynced: Date.now() });
      await this.importPdfs(account, next, parseLibrary(text).refs.values());
    } catch (err) {
      this.set({ error: err instanceof Error ? err.message : String(err) });
    } finally {
      this.set({ syncing: false });
    }
  }
}
