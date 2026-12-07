import * as Y from 'yjs';
import type { SyncActivity } from '../platform/types';
import type { PlatformAdapter } from '../platform';
import { CHUNK, MAX_FILE, fromBase64, toBase64, seal, unseal, sha256 } from './relayCrypto';
import { RelayClient, type RelayConnection } from './relayClient';
import {
  allowed,
  copyPath,
  createFile,
  files,
  heads,
  markdown,
  revise,
  setMarkdown,
  validate,
  type Revision,
} from './relayModel';

const ROOT = '.benchwork/relay';
const CHECKPOINT = `${ROOT}/checkpoint.json`;
const OUTBOX = `${ROOT}/outbox`;
/** New file content read before the engine saves its history and uploads. */
const BATCH_BYTES = 64 * 1024 * 1024;
/** Envelopes sent between checkpoints; a crash resends at most these (the relay deduplicates). */
const SAVE_EVERY = 32;
const enc = new TextEncoder();
interface Projection {
  object: string;
  hash: string;
  revision: string;
}
interface Pending {
  id: string;
  kind: 'put' | 'append';
  /** A sealed envelope kept inline: only in checkpoints from before the outbox folder. */
  payload?: string;
  /** Vault path of the sealed envelope in the outbox folder. */
  file?: string;
}
/** An envelope is either inline (older checkpoints) or a file in the outbox folder. */
function validPending(value: Partial<Pending>): boolean {
  return (
    typeof value.id === 'string' &&
    (value.kind === 'put' || value.kind === 'append') &&
    (typeof value.payload === 'string' ||
      (typeof value.file === 'string' &&
        value.file.startsWith(`${OUTBOX}/`) &&
        !value.file.split('/').includes('..')))
  );
}
interface Inbox {
  count: number;
  parts: Record<string, string>;
}
interface Checkpoint {
  protocol: number;
  vault: string;
  state: string;
  checksum: string;
  cursor: number;
  projected: Record<string, Projection>;
  observed: Record<string, string | null>;
  pending: Pending[];
  inbox: Record<string, Inbox>;
  bootstrapped: boolean;
  projection: Record<string, string> | null;
  basis: string | null;
  /** This history's own outbox subfolder, so an archived history keeps its envelopes. */
  outbox?: string;
}
/** How far a sync has got, for the status line. */
export interface RelayProgress {
  activity?: SyncActivity;
  files: number;
  total: number;
  sent: number;
}
/** A short status line, such as "Sending files: 120 of 1,019 read, 312 pieces sent". */
export function describeProgress(progress: RelayProgress): string {
  const n = (value: number) => value.toLocaleString('en-GB');
  if (progress.activity) {
    const { phase, done, total, path } = progress.activity;
    const count =
      total === undefined ? (done ? ' · ' + n(done) : '') : ' · ' + n(done) + ' of ' + n(total);
    return phase + count + (path ? ' · ' + path : '');
  }
  const pieces = `${n(progress.sent)} ${progress.sent === 1 ? 'piece' : 'pieces'} sent`;
  if (!progress.total) return `Sending changes: ${pieces}`;
  return `Sending files: ${n(progress.files)} of ${n(progress.total)} read, ${pieces}`;
}
export interface RelayReport {
  uploaded: number;
  downloaded: number;
  conflicts: string[];
  skipped: string[];
}
interface Target {
  object: string;
  revision: string;
  text?: string;
  binary?: Revision;
}

/**
 * Network-independent file history. One atomic checkpoint contains the Yjs state,
 * the ordered list of encrypted envelopes still to send, received partial updates,
 * cursor and file baselines. Each sealed envelope is its own file in the outbox
 * folder, written before the checkpoint that lists it, so the checkpoint stays
 * small whatever the size of the vault. Files are projections; the checkpoint is
 * durable replication history.
 */
export class RelayEngine {
  /** New file content read before saving history and sending; smaller in tests. */
  static batchBytes = BATCH_BYTES;
  beforeProject: () => Promise<void> = () => Promise.resolve();
  onProgress: (progress: RelayProgress) => void = () => undefined;
  readonly doc = new Y.Doc();
  readonly client: RelayClient;
  private state!: Checkpoint;
  private updates: Uint8Array[] = [];
  /** The encoded Yjs state, kept until the document changes. */
  private encoded: { state: string; checksum: string } | null = null;
  private progress: RelayProgress = { files: 0, total: 0, sent: 0 };
  private stopWatching: () => void = () => undefined;
  private scanHashes = new Map<
    string,
    { modified: number | null; size: number; hash: string; checked: number }
  >();
  private constructor(
    readonly platform: PlatformAdapter,
    readonly connection: RelayConnection,
  ) {
    this.client = new RelayClient(platform, connection);
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      this.encoded = null;
      if (origin !== 'remote') this.updates.push(update);
    });
  }
  static async open(
    platform: PlatformAdapter,
    connection: RelayConnection,
    initialise = false,
    rebuild = false,
  ): Promise<RelayEngine> {
    const engine = new RelayEngine(platform, connection);
    if (initialise && (await platform.exists(CHECKPOINT))) {
      let existing: { vault?: string } = {};
      try {
        existing = JSON.parse(await platform.readText(CHECKPOINT)) as { vault?: string };
      } catch {
        /* Explicit enrolment archives damaged history. */
      }
      if (rebuild || existing.vault !== connection.vault)
        await platform.rename(CHECKPOINT, `${ROOT}/history-${crypto.randomUUID()}.json`);
    }
    if (await platform.exists(CHECKPOINT)) {
      const state = JSON.parse(await platform.readText(CHECKPOINT)) as Partial<Checkpoint>;
      if (
        state.protocol !== 1 ||
        state.vault !== connection.vault ||
        !Number.isSafeInteger(state.cursor) ||
        (state.cursor ?? -1) < 0 ||
        typeof state.state !== 'string' ||
        typeof state.checksum !== 'string' ||
        !state.projected ||
        !state.observed ||
        !Array.isArray(state.pending) ||
        !state.inbox
      )
        throw new Error(
          'Sync history does not match this connection. Reconnect explicitly; files have been kept.',
        );
      const bytes = fromBase64(state.state);
      if ((await sha256(bytes)) !== state.checksum)
        throw new Error('Sync history is damaged. Restore its backup before reconnecting.');
      Y.applyUpdate(engine.doc, bytes, 'remote');
      validate(engine.doc);
      if (!state.pending.every(validPending))
        throw new Error('Sync history is damaged. Restore its backup before reconnecting.');
      engine.state = state as Checkpoint;
      engine.encoded = { state: state.state, checksum: state.checksum };
      if (!engine.state.outbox) {
        engine.state.outbox = crypto.randomUUID();
        await engine.persist();
      }
      await engine.removeOrphans();
    } else {
      if (!initialise)
        throw new Error(
          'Sync history is missing. Automatic reconnect is stopped to protect the other devices.',
        );
      engine.state = {
        protocol: 1,
        vault: connection.vault,
        state: '',
        checksum: '',
        cursor: 0,
        projected: {},
        observed: {},
        pending: [],
        inbox: {},
        bootstrapped: connection.owner && !rebuild,
        projection: null,
        basis: null,
        outbox: crypto.randomUUID(),
      };
      await platform.ensureDir(ROOT);
      await engine.persist();
    }
    engine.stopWatching = platform.watch(({ paths }) => {
      for (const path of paths) engine.scanHashes.delete(path);
    });
    return engine;
  }
  destroy(): void {
    this.stopWatching();
    this.doc.destroy();
  }
  private async persist(): Promise<void> {
    if (!this.encoded) {
      const bytes = Y.encodeStateAsUpdate(this.doc);
      this.encoded = { state: toBase64(bytes), checksum: await sha256(bytes) };
    }
    this.state.state = this.encoded.state;
    this.state.checksum = this.encoded.checksum;
    await this.platform.writeTextAtomic(CHECKPOINT, JSON.stringify(this.state));
  }
  private folder(): string {
    return `${OUTBOX}/${this.state.outbox ?? 'legacy'}`;
  }
  /** Writes a sealed envelope to the outbox folder. A checkpoint lists it afterwards. */
  private async queue(kind: Pending['kind'], id: string, payload: string): Promise<Pending> {
    const folder = this.folder();
    if (!(await this.platform.exists(folder))) await this.platform.ensureDir(folder);
    const file = `${folder}/${id}.txt`;
    await this.platform.writeTextAtomic(file, payload);
    return { kind, id, file };
  }
  /** Removes outbox files no checkpoint lists, left by a crash before a checkpoint. */
  private async removeOrphans(): Promise<void> {
    const folder = this.folder();
    if (!(await this.platform.exists(folder))) return;
    const listed = new Set(this.state.pending.map((p) => p.file));
    for (const entry of await this.platform.listDir(folder))
      if (!entry.isDir && !listed.has(entry.path))
        await this.platform.removeSyncOutbox(entry.path).catch(() => undefined);
  }
  /** Removes sent envelopes' files once a saved checkpoint no longer lists them. */
  private async discard(sent: Pending[]): Promise<void> {
    for (const item of sent)
      if (item.file) await this.platform.removeSyncOutbox(item.file).catch(() => undefined);
  }
  /** Atomically record unsent edits and their exact envelope identities before networking. */
  private async journal(): Promise<void> {
    if (this.updates.length) {
      const batch = crypto.randomUUID();
      const update = Y.mergeUpdates(this.updates);
      const length = 256 * 1024,
        count = Math.ceil(update.length / length);
      const pending: Pending[] = [];
      for (let index = 0; index < count; index += 1) {
        const id = `${batch}_${String(index)}`;
        const bytes = enc.encode(
          JSON.stringify({
            batch,
            index,
            count,
            bytes: toBase64(update.slice(index * length, (index + 1) * length)),
          }),
        );
        pending.push(
          await this.queue(
            'append',
            id,
            await seal(this.connection.key, this.connection.vault, id, 'update', bytes),
          ),
        );
      }
      this.state.pending.push(...pending);
      this.updates = [];
    }
    await this.persist();
  }
  private activity(phase: SyncActivity['phase'], done = 0, total?: number, path?: string) {
    const previous = this.progress.activity;
    const started =
      previous?.phase === phase &&
      (phase !== 'Downloading file' || path === previous.path) &&
      done > 0
        ? previous.started
        : Date.now();
    this.progress.activity = {
      phase,
      done,
      started,
      ...(total !== undefined ? { total } : {}),
      ...(path ? { path } : {}),
    };
    this.onProgress({ ...this.progress });
  }
  private async upload(report: RelayReport): Promise<void> {
    // Each file's chunks are queued before the catalogue revision that references them.
    const total = this.state.pending.length;
    if (total) this.activity('Sending changes', 0, total);
    let sent: Pending[] = [];
    const save = async () => {
      if (!sent.length) return;
      await this.persist();
      // Outbox files go only once the saved checkpoint no longer lists them.
      await this.discard(sent);
      sent = [];
    };
    try {
      while (this.state.pending.length) {
        const item = this.state.pending[0];
        if (!item) break;
        const payload = item.payload ?? (await this.platform.readText(item.file ?? ''));
        await this.client.call(item.kind, { id: item.id, payload });
        this.state.pending.shift();
        sent.push(item);
        report.uploaded += 1;
        this.progress.sent += 1;
        this.activity('Sending changes', total - this.state.pending.length, total);
        // A crash before the next checkpoint resends these envelopes; the server deduplicates.
        if (sent.length >= SAVE_EVERY) await save();
      }
    } finally {
      await save();
    }
  }
  private async pull(report: RelayReport): Promise<void> {
    this.activity('Receiving changes');
    for (;;) {
      const result = await this.client.call<{
        events: { seq: number; id: string; payload: string }[];
      }>('events', { after: this.state.cursor });
      if (!Array.isArray(result.events) || result.events.length > 32)
        throw new Error('Invalid relay event list.');
      if (!result.events.length) return;
      let dirty = false;
      try {
        for (const event of result.events) {
          if (
            !Number.isSafeInteger(event.seq) ||
            event.seq <= this.state.cursor ||
            !/^[\da-f-]{36}_\d{1,3}$/i.test(event.id)
          )
            throw new Error('Invalid relay sequence.');
          const part = JSON.parse(
            new TextDecoder().decode(
              await unseal(
                this.connection.key,
                this.connection.vault,
                event.id,
                'update',
                event.payload,
              ),
            ),
          ) as { batch: string; index: number; count: number; bytes: string };
          if (
            event.id !== `${part.batch}_${String(part.index)}` ||
            !Number.isInteger(part.count) ||
            part.count < 1 ||
            part.count > 256 ||
            !Number.isInteger(part.index) ||
            part.index < 0 ||
            part.index >= part.count ||
            typeof part.bytes !== 'string' ||
            part.bytes.length > 350000
          )
            throw new Error('Invalid sync update fragment.');
          const inbox = this.state.inbox[part.batch] ?? { count: part.count, parts: {} };
          if (inbox.count !== part.count || Object.keys(this.state.inbox).length > 256)
            throw new Error('Too many incomplete sync updates.');
          inbox.parts[String(part.index)] = part.bytes;
          this.state.inbox[part.batch] = inbox;
          if (Object.keys(inbox.parts).length === inbox.count) {
            const parts = Array.from({ length: inbox.count }, (_, i) =>
              fromBase64(inbox.parts[String(i)] ?? ''),
            );
            const joined = new Uint8Array(parts.reduce((n, b) => n + b.length, 0));
            let offset = 0;
            for (const bytes of parts) {
              joined.set(bytes, offset);
              offset += bytes.length;
            }
            const candidate = new Y.Doc();
            try {
              Y.applyUpdate(candidate, Y.encodeStateAsUpdate(this.doc));
              Y.applyUpdate(candidate, joined);
              validate(candidate);
              Y.applyUpdate(this.doc, joined, 'remote');
            } finally {
              candidate.destroy();
            }
            this.state.inbox = Object.fromEntries(
              Object.entries(this.state.inbox).filter(([id]) => id !== part.batch),
            );
          }
          this.state.cursor = event.seq;
          dirty = true;
          report.downloaded += 1;
          this.activity('Receiving changes', report.downloaded);
        }
      } finally {
        if (dirty) await this.persist();
      }
    }
  }
  private async scan(report: RelayReport): Promise<Map<string, string>> {
    const found = new Map<string, string>(),
      names = new Set<string>();
    let entries = 0;
    this.activity('Checking files');
    const visit = async (folder: string) => {
      for (const entry of await this.platform.listDir(folder)) {
        if (++entries > 25000) throw new Error('This vault exceeds the cloud sync entry limit.');
        const path = entry.path;
        if (entries % 64 === 0) this.activity('Checking files', entries, undefined, path);
        if (entry.isDir) {
          if (
            path === '.benchwork' ||
            path === '.benchwork/modules' ||
            path.startsWith('.benchwork/modules/') ||
            allowed(path)
          )
            await visit(path);
        } else if (allowed(path)) {
          if (names.has(path.toLowerCase()))
            throw new Error(`Resolve the file-name case collision: ${path}`);
          names.add(path.toLowerCase());
          if (entry.size > MAX_FILE) {
            report.skipped.push(path);
            continue;
          }
          const cached = this.scanHashes.get(path);
          const fresh =
            cached &&
            entry.modified !== null &&
            cached.modified === entry.modified &&
            cached.size === entry.size &&
            Date.now() - cached.checked < 60000;
          const hash = fresh ? cached.hash : await this.platform.hashFile(path);
          if (!fresh)
            this.scanHashes.set(path, {
              modified: entry.modified,
              size: entry.size,
              hash,
              checked: Date.now(),
            });
          found.set(path, hash);
        }
      }
    };
    await visit('');
    return found;
  }
  private targets(report: RelayReport): Map<string, Target> {
    const out = new Map<string, Target>(),
      names = new Map<string, string>();
    for (const [id, file] of [...files(this.doc)].sort(([a], [b]) => a.localeCompare(b))) {
      const path = String(file.get('path'));
      const versions = heads(file),
        alive = versions.filter(([, v]) => !v.deleted);
      if (!alive.length) continue;
      if (alive.length !== versions.length)
        report.conflicts.push(`${path}: deletion and edit both kept in history`);
      const text = file.get('kind') === 'text';
      const selected = text ? alive.slice(0, 1) : alive;
      for (const [index, [revision, value]] of selected.entries()) {
        let target =
          index === 0 && !names.has(path.toLowerCase())
            ? path
            : copyPath(path, index === 0 ? id : revision);
        if (names.has(target.toLowerCase())) target = copyPath(target, id);
        if (names.has(target.toLowerCase()))
          throw new Error(`Resolve the sync path collision: ${target}`);
        names.set(target.toLowerCase(), id);
        out.set(target, {
          object: id,
          revision: text ? versions.map(([r]) => r).join(',') : revision,
          ...(text ? { text: markdown(file) } : { binary: value }),
        });
        if (target !== path) report.conflicts.push(target);
      }
    }
    // A file must not become the parent folder of another file.
    const sorted = [...out.keys()].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    const all = new Set(sorted.map((p) => p.toLowerCase()));
    for (const path of sorted) {
      const parts = path.toLowerCase().split('/');
      parts.pop();
      while (parts.length) {
        if (all.has(parts.join('/')))
          throw new Error(`A file and folder have the same name: ${path}`);
        parts.pop();
      }
    }
    return out;
  }
  private async binary(bytes: Uint8Array): Promise<Revision> {
    const chunks: string[] = [];
    const pending: Pending[] = [];
    for (let index = 0; index < bytes.length; index += CHUNK) {
      const id = crypto.randomUUID();
      chunks.push(id);
      pending.push(
        await this.queue(
          'put',
          id,
          await seal(
            this.connection.key,
            this.connection.vault,
            id,
            'blob',
            bytes.slice(index, index + CHUNK),
          ),
        ),
      );
    }
    this.state.pending.push(...pending);
    return { deleted: false, parents: [], chunks, hash: await sha256(bytes), size: bytes.length };
  }
  private async ingest(current: Map<string, string>, report: RelayReport): Promise<void> {
    const skipped = new Set(report.skipped);
    const targets = this.targets(report);
    // Match a moved file by its previous content, preserving its object/history.
    const missing = Object.entries(this.state.projected).filter(
      ([p]) => !current.has(p) && !skipped.has(p),
    );
    const changed = [...current].filter(([path, hash]) => this.state.observed[path] !== hash);
    this.progress = { files: 0, total: changed.length, sent: 0 };
    let queued = 0;
    for (const [path, hash] of changed) {
      // A large first sync saves and sends as it goes, so the outbox stays small.
      if (queued >= RelayEngine.batchBytes) {
        await this.journal();
        await this.upload(report);
        queued = 0;
      }
      this.activity('Preparing files', this.progress.files, changed.length, path);
      this.progress.files += 1;
      const before = this.state.projected[path];
      // Conflict projections become their own file when changed, rather than editing the winner.
      const old = before && files(this.doc).get(before.object);
      const original = old?.get('path') === path ? old : undefined;
      const moved =
        !before &&
        missing.find(
          ([from, p]) => p.hash === hash && files(this.doc).get(p.object)?.get('path') === from,
        );
      let file = original;
      if (moved) {
        file = files(this.doc).get(moved[1].object);
        file?.set('path', path);
        missing.splice(missing.indexOf(moved), 1);
      }
      const bytes = await this.platform.readBytes(path, MAX_FILE);
      if ((await sha256(bytes)) !== hash)
        throw new Error(`File changed during sync; retrying: ${path}`);
      queued += bytes.length;
      const textual = /\.md$/i.test(path) && bytes.length <= 4 * 1024 * 1024;
      if (!file) {
        // An unchanged received copy does not create another independently seeded document.
        const remote = targets.get(path);
        if (
          remote &&
          (remote.text !== undefined
            ? await sha256(enc.encode(remote.text))
            : remote.binary?.hash) === hash
        ) {
          this.state.projected[path] = { object: remote.object, revision: remote.revision, hash };
          this.state.observed[path] = hash;
          continue;
        }
        [, file] = createFile(this.doc, path, textual);
      }
      if (file.get('kind') === 'text' && textual)
        setMarkdown(file, new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      else if (file.get('kind') === 'text')
        throw new Error(`Note exceeds the 4 MB text sync limit: ${path}`);
      else {
        const revision = await this.binary(bytes);
        revise(file, revision);
      }
      this.state.observed[path] = hash;
    }
    for (const [path, previous] of missing) {
      if (this.state.observed[path] === null) continue;
      const file = files(this.doc).get(previous.object);
      if (file?.get('path') === path && heads(file).some(([, v]) => !v.deleted)) {
        revise(file, { deleted: true });
      } else if (file && file.get('kind') === 'binary') {
        // Deleting a projected binary conflict copy resolves that branch in favour of the winner.
        const alive = heads(file).filter(([, v]) => !v.deleted);
        const winner = alive.find(([id]) => id !== previous.revision);
        if (winner && alive.some(([id]) => id === previous.revision)) {
          const [winnerId, value] = winner;
          (file.get('versions') as Y.Map<Revision>).set(crypto.randomUUID(), {
            deleted: false,
            parents: [winnerId, previous.revision],
            ...(value.chunks ? { chunks: [...value.chunks] } : {}),
            ...(value.hash !== undefined ? { hash: value.hash } : {}),
            ...(value.size !== undefined ? { size: value.size } : {}),
          });
        }
      }
      this.state.observed[path] = null;
    }
    await this.journal();
  }
  private async bytes(target: Target, path: string): Promise<Uint8Array> {
    if (target.text !== undefined) return enc.encode(target.text);
    const revision = target.binary;
    if (!revision) throw new Error('Missing sync file content.');
    const bytes = new Uint8Array(revision.size ?? 0);
    let offset = 0;
    const chunks = revision.chunks ?? [];
    this.activity('Downloading file', 0, chunks.length, path);
    // Fetch independent encrypted pieces four at a time; assemble in catalogue order.
    for (let i = 0; i < chunks.length; i += 4) {
      const pieces = await Promise.all(
        chunks.slice(i, i + 4).map(async (id) => {
          const result = await this.client.call<{ payload: string }>('get', { id });
          return unseal(this.connection.key, this.connection.vault, id, 'blob', result.payload);
        }),
      );
      for (const chunk of pieces) {
        if (offset + chunk.length > bytes.length) throw new Error('Attachment size mismatch.');
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      this.activity('Downloading file', i + pieces.length, chunks.length, path);
    }
    if (offset !== bytes.length || (await sha256(bytes)) !== revision.hash)
      throw new Error('Attachment verification failed. Local content was kept.');
    return bytes;
  }
  private async project(current: Map<string, string>, report: RelayReport): Promise<void> {
    await this.beforeProject();
    const targets = this.targets(report);
    let dirty = 0;
    const flush = async () => {
      if (!dirty) return;
      await this.persist();
      dirty = 0;
    };
    try {
      for (const [path, target] of targets) {
        const expected = current.get(path) ?? null;
        const unchanged = this.state.projected[path];
        if (
          unchanged?.object === target.object &&
          unchanged.revision === target.revision &&
          unchanged.hash === expected
        )
          continue;
        this.activity('Updating local files', 0, undefined, path);
        // The scan has already verified this local binary. Avoid downloading our own upload.
        let hash = target.binary?.hash;
        if (!hash || hash !== expected) {
          const bytes = await this.bytes(target, path);
          hash = await sha256(bytes);
          if (hash !== expected) {
            if (!(await this.platform.relay?.apply(path, expected, toBase64(bytes)))) {
              this.scanHashes.delete(path);
              throw new Error(`New local edits were kept; sync will retry: ${path}`);
            }
          }
        }
        this.state.projected[path] = { object: target.object, revision: target.revision, hash };
        this.state.observed[path] = hash;
        if (++dirty >= SAVE_EVERY) await flush();
      }
      for (const [path, previous] of Object.entries(this.state.projected)) {
        if (targets.has(path) || report.skipped.includes(path)) continue;
        const expected = current.get(path) ?? null;
        // Only delete our known projection; an unobserved external edit is never removed.
        if (expected !== null && expected !== previous.hash)
          throw new Error(`Local changes prevented deletion: ${path}`);
        if (expected !== null && !(await this.platform.relay?.apply(path, expected, null)))
          throw new Error(`Local changes prevented deletion: ${path}`);
        this.state.projected = Object.fromEntries(
          Object.entries(this.state.projected).filter(([name]) => name !== path),
        );
        this.state.observed[path] = null;
        if (++dirty >= SAVE_EVERY) await flush();
      }
    } finally {
      await flush();
    }
  }
  async sync(): Promise<RelayReport> {
    this.progress = { files: 0, total: 0, sent: 0 };
    const report: RelayReport = { uploaded: 0, downloaded: 0, conflicts: [], skipped: [] };
    if (this.state.projection) {
      // Finish a journalled export after a crash before importing file changes as
      // new edits. Otherwise an old file could undo a received update.
      const expected = new Map(Object.entries(this.state.projection));
      const disk = await this.scan(report);
      const branch = new Y.Doc();
      Y.applyUpdate(branch, fromBase64(this.state.basis ?? this.state.state));
      let changed = false;
      try {
        for (const path of new Set([...expected.keys(), ...this.targets(report).keys()])) {
          const actual = disk.get(path) ?? null,
            prior = expected.get(path) ?? null;
          const projected = this.state.projected[path];
          if (actual === prior || (projected && actual === projected.hash)) {
            if (actual !== null) expected.set(path, actual);
            continue;
          }
          if (actual === null && !projected && this.state.observed[path] === null) {
            expected.delete(path);
            continue;
          }
          let file = projected ? files(branch).get(projected.object) : undefined;
          if (!file) {
            const candidates = [...files(branch).values()].filter((f) => f.get('path') === path);
            file = candidates[0];
          }
          if (actual !== null) {
            const bytes = await this.platform.readBytes(path, MAX_FILE);
            if ((await sha256(bytes)) !== actual)
              throw new Error(`File is still changing: ${path}`);
            const textual = /\.md$/i.test(path) && bytes.length <= 4 * 1024 * 1024;
            if (!file) [, file] = createFile(branch, path, textual);
            if (file.get('kind') === 'text' && textual)
              setMarkdown(file, new TextDecoder('utf-8', { fatal: true }).decode(bytes));
            else if (file.get('kind') === 'binary') revise(file, await this.binary(bytes));
            else throw new Error(`Note exceeds the text sync limit: ${path}`);
            expected.set(path, actual);
          } else {
            if (file) revise(file, { deleted: true });
            expected.delete(path);
          }
          changed = true;
        }
        if (changed) {
          Y.applyUpdate(this.doc, Y.encodeStateAsUpdate(branch));
          await this.journal();
          await this.upload(report);
        }
      } finally {
        branch.destroy();
      }
      await this.project(expected, report);
      this.state.projection = null;
      this.state.basis = null;
      await this.persist();
    }
    // Enrolment downloads the one bootstrap history before importing local files.
    if (!this.state.bootstrapped) {
      await this.pull(report);
      // Divergent existing files are kept under a separate stable identity. Identical
      // existing notes adopt the received history rather than seeding it again.
      this.state.bootstrapped = true;
      await this.persist();
    }
    const current = await this.scan(report);
    await this.ingest(current, report);
    await this.upload(report);
    this.state.projection = Object.fromEntries(current);
    this.state.basis = toBase64(Y.encodeStateAsUpdate(this.doc));
    await this.persist();
    await this.pull(report);
    await this.project(current, report);
    this.state.projection = null;
    this.state.basis = null;
    await this.persist();
    this.activity('Finishing sync');
    return { ...report, conflicts: [...new Set(report.conflicts)] };
  }
}
