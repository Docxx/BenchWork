/**
 * Everything the core needs from the operating system. Each platform (Tauri
 * desktop, Android, later Apple, and the in-memory adapter for tests) supplies
 * one of these, so platform code never leaks into shared UI.
 *
 * All vault paths are relative to the open vault, use `/` separators, and
 * `""` means the vault root. See `vaultPath.ts` for the rules.
 */
export interface HttpRequest {
  url: string;
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  body?: string;
}
export interface HttpResponse {
  status: number;
  body: string;
  retryAfter: string | null;
}

/** Links that open BenchWork from outside. */
export interface AppLinkSource {
  /** Calls `onLink` for the link that started the app, if any, and each one after. Returns a stop function. */
  listen(onLink: (url: string) => void): () => void;
}

export interface PlatformAdapter {
  readonly updates?: AppUpdates | null;
  readonly relay?: RelayAdapter | null;
  readonly labelBluetooth?: import('./labelBluetooth').LabelBluetoothTransport | null;
  /** Opens a reviewed draft to the fixed BenchWork feedback address; never sends it. */
  openFeedbackEmail?: (subject: string, body: string) => Promise<void>;
  readonly nativeSync?: NativeSyncAdapter | null;
  readonly materials?: MaterialFiles;
  readonly audience?: AudienceDisplay | null;
  readonly fileTransfers?: FileTransfers | null;
  /** `benchwork://` links opened from outside, such as a scanned QR code; null where unsupported. */
  readonly appLinks?: AppLinkSource | null;
  /** Authenticated Microsoft HTTPS, without browser cookies or redirects. */
  microsoftRequest(request: HttpRequest): Promise<HttpResponse>;
  /** Device-local encrypted data, never written into a vault. */
  secureRead(key: string): Promise<string | null>;
  secureWrite(key: string, value: string | null): Promise<void>;
  readonly kind: DeviceKind;

  /** Shows a folder picker. Resolves to the chosen folder, or null if cancelled. */
  pickFolder(options: { title: string }): Promise<string | null>;

  /**
   * For choosing folders inside the app, where the system's own picker
   * gives no folder paths (Android). Null where pickFolder works.
   */
  readonly folderBrowser: FolderBrowser | null;

  /**
   * Turns the system's handwriting-to-text on or off for the app's window,
   * where there is one (Android): with it on, a pen writing in text becomes
   * typed text. Does nothing elsewhere.
   */
  setStylusHandwriting(on: boolean): void;

  /** Running the person's own programs, such as Python scripts; null on the tablet. */
  readonly programs: ProgramRunner | null;

  /** Handwriting to text, where the device offers it (the tablet); null elsewhere. */
  readonly handwriting: HandwritingRecognizer | null;

  /**
   * Reads a web address's text. Only modules that name the site in their
   * manifest reach this, through ctx.web. Fails with a plain message when
   * offline or when the site answers with an error.
   */
  downloadPaper(url: string, zoteroKey?: string): Promise<Uint8Array>;
  /**
   * Opens a paper's page in a BenchWork browser window, where the person
   * downloads the PDF themselves; resolves with that PDF. Null where the
   * device has no such window (the tablet, for now).
   */
  readonly browseForPaper: ((url: string) => Promise<Uint8Array>) | null;
  fetchText(url: string): Promise<string>;

  /** Opens a web address in the device's browser. */
  openWebLink(url: string): Promise<void>;

  /**
   * Starts a program on this computer, or a shortcut to one, by its full
   * path. Null where programs cannot be started, as on the tablet.
   */
  readonly launchProgram: ((path: string) => Promise<void>) | null;

  /** Opens a vault file in the program the system uses for it, such as Word; null on the tablet. */
  readonly openInSystem: ((path: string) => Promise<void>) | null;
  /** Opens a vault folder in the desktop file manager; relative to the vault. */
  readonly openFolderInSystem?: ((path: string) => Promise<void>) | null;

  /**
   * The app's own window buttons, where the system's title bar is hidden
   * (the computer); null where the system draws the window (the tablet).
   */
  readonly windowFrame: WindowFrame | null;

  /** Whole-vault backups to a folder outside the vault; null where folders cannot be picked. */
  readonly backups: VaultBackups | null;

  /**
   * The vault a folder belongs to: the nearest folder at or above it that has
   * a `.benchwork` folder, skipping `.benchwork` folders themselves. Null if
   * it is not inside a vault.
   */
  findVaultRoot(path: string): Promise<VaultOwner | null>;

  /** Opens a folder as the vault. Resolves to its full path for display. */
  setVaultRoot(root: string): Promise<string>;

  listDir(path: string): Promise<DirEntry[]>;
  readText(path: string): Promise<string>;
  /** Writes via a temporary file and rename. The parent folder must exist. */
  writeTextAtomic(path: string, text: string): Promise<void>;
  /** Creates the folder and any missing parents. */
  ensureDir(path: string): Promise<void>;
  exists(path: string): Promise<boolean>;

  /** Creates a file, failing with AlreadyExists rather than overwriting one. */
  createNew(path: string, text: string): Promise<void>;
  /**
   * Renames or moves a file or folder. Fails with AlreadyExists if `to` is
   * taken (a change of case alone is allowed where names ignore case).
   */
  rename(from: string, to: string): Promise<void>;
  /** Writes binary data, such as a pasted image, safely like writeTextAtomic. */
  writeBytes(path: string, data: Uint8Array): Promise<void>;
  /**
   * Copies a file from outside the vault (a full path, from a drop) to `to`.
   * Fails with TooLarge over `maxBytes`, AlreadyExists if `to` is taken.
   * Resolves to the number of bytes copied.
   */
  copyIn(externalPath: string, to: string, maxBytes: number): Promise<number>;
  /** Shows a file picker. Resolves to the full paths chosen; empty if cancelled. */
  pickFiles(options: { title: string; multiple: boolean }): Promise<string[]>;
  /** Reads a vault file as bytes, for previews. Fails with TooLarge over `maxBytes`. */
  readBytes(path: string, maxBytes: number): Promise<Uint8Array>;
  /**
   * Size and modified time of a vault file, or with `external` true, of a
   * full path outside the vault (a linked file).
   */
  fileInfo(path: string, external?: boolean): Promise<FileInfo>;
  /** The file's SHA-256 as lower-case hex. `external` as for fileInfo. */
  hashFile(path: string, external?: boolean): Promise<string>;
  /** Moves a file or folder to the Recycle Bin. Nothing deletes permanently. */
  trash(path: string): Promise<void>;
  /**
   * Deletes one of BenchWork's own snapshot files, to keep only recent ones.
   * Refuses anything that is not a file in `.benchwork/snapshots/`.
   */
  removeSnapshot(path: string): Promise<void>;
  /**
   * Deletes one encrypted piece that Cloud sync has finished uploading.
   * Refuses anything that is not a file in `.benchwork/relay/outbox/`.
   */
  removeSyncOutbox(path: string): Promise<void>;
  /**
   * Calls `listener` with paths that changed in the open vault, from any
   * source, BenchWork included. Returns a function that stops listening.
   */
  watch(listener: (change: VaultChange) => void): () => void;
  /** A URL an <img> can load a vault file from, or null if there is none. */
  assetUrl(path: string): string | null;
  /**
   * Runs `handler` when the user closes the app, and waits for it before
   * closing, so unsaved work can be saved. False or rejection cancels closing.
   * Returns a function that stops listening.
   */
  onExitRequested(handler: () => Promise<boolean>): () => void;

  /** Per-device settings, stored outside the vault. Null if never saved. */
  loadAppSettings(): Promise<unknown>;
  saveAppSettings(settings: unknown): Promise<void>;

  /** The open vault's search index, in `.benchwork/index.sqlite`. */
  readonly index: SearchIndex;

  /** Pandoc's version, or null if it is not installed (always null on tablets). */
  pandocVersion(): Promise<string | null>;
  /** Converts Markdown to Word with Pandoc. Every path is a vault path. */
  pandocToWord(options: PandocWordOptions): Promise<void>;
}

export interface AvailableUpdate {
  version: string;
  notes: string;
  size: number;
}
export interface AppUpdates {
  check: () => Promise<AvailableUpdate | null>;
  download: (
    version: string,
    progress: (downloaded: number, total: number) => void,
  ) => Promise<void>;
  prepareInstall: () => Promise<boolean>;
  install: () => Promise<void>;
}

/** Pinned relay networking and conditional, recoverable file projection. */
export interface RelayAdapter {
  exportDetails?: (text: string) => Promise<string>;
  request: (endpoint: string, certificate: string, body: string) => Promise<string>;
  apply: (path: string, expected: string | null, bytes: string | null) => Promise<boolean>;
  /** Account sign-in; absent where accounts are unavailable. */
  account?: AccountAdapter;
}

/** Argon2id settings for the account password, as the relay stores them. */
export interface AccountKdf {
  alg: 'argon2id';
  m: number;
  t: number;
  p: number;
}

/** The device side of account sign-in. */
export interface AccountAdapter {
  /** The built-in relay address and this device's suggested name. */
  relay: () => Promise<{ endpoint: string; certificate: string; device: string }>;
  /** Argon2id of the password: 64 bytes, base64. */
  deriveKey: (password: string, salt: string, kdf: AccountKdf) => Promise<string>;
  /** Makes an empty folder for a vault from the account and returns its path. */
  prepareFolder: (name: string) => Promise<string>;
}

export interface SyncConnection {
  endpoint: string;
  certificate: string;
  vault: string;
  token: string;
}
export interface SyncInvitation {
  version: number;
  endpoint: string;
  certificate: string;
  vault: string;
  secret: string;
  expires: number;
}
export interface SyncHostStatus {
  running: boolean;
  endpoint: string;
  devices: string[];
}
export interface SyncPairing {
  text: string;
  svg: string;
  expires: number;
}
export interface SyncReport {
  uploaded: number;
  downloaded: number;
  conflicts: string[];
  skipped: string[];
}
export interface SyncActivity {
  phase:
    | 'Checking files'
    | 'Syncing desktop files'
    | 'Preparing files'
    | 'Sending changes'
    | 'Receiving changes'
    | 'Downloading file'
    | 'Updating local files'
    | 'Finishing sync';
  done: number;
  total?: number;
  path?: string;
  started: number;
}

export interface DesktopFileProgress {
  done: number;
  total: number;
  path: string;
}
export interface NativeSyncAdapter {
  localAddress: () => Promise<string>;
  start: (ip: string, otherSyncStopped: boolean) => Promise<SyncHostStatus>;
  stop: () => Promise<void>;
  status: () => Promise<SyncHostStatus>;
  invitation: () => Promise<SyncPairing>;
  exportInvitation: (text: string) => Promise<string>;
  readInvitation: (source: string) => Promise<SyncInvitation>;
  join: (invitation: SyncInvitation, name: string) => Promise<SyncConnection>;
  sync: (
    connection: SyncConnection,
    otherSyncStopped: boolean,
    onProgress?: (progress: DesktopFileProgress) => void,
  ) => Promise<SyncReport>;
  revoke: () => Promise<void>;
}

/**
 * Stores what was read from pages and searches it. Disposable: it can be
 * cleared and rebuilt from the vault at any time.
 */
export interface SearchIndex {
  /** Opens the open vault's index, creating it if needed. */
  open(): Promise<{ fresh: boolean }>;
  close(): Promise<void>;
  /** Every page held, with the size and time it had when read. */
  entries(): Promise<IndexEntry[]>;
  /** Removes `removes` (files, or folders and all in them), then adds or replaces `upserts`. */
  apply(upserts: readonly IndexedPage[], removes: readonly string[]): Promise<void>;
  clear(): Promise<void>;
  /** Pages matching what someone typed, best first. */
  search(query: string, limit: number): Promise<SearchHit[]>;
  /** Links whose key is one of `keys` (see linkKey), with the page each is in. */
  backlinks(keys: readonly string[]): Promise<LinkRef[]>;
  /** Every page, sorted by path. */
  pages(): Promise<PageRef[]>;
  /** Every tag with how many pages have it; case is ignored. */
  tags(): Promise<TagCount[]>;
  /** Pages with `tag` or a tag nested under it, ignoring case, by title. */
  tagged(tag: string, limit: number): Promise<SearchHit[]>;
}

export interface LinkRef {
  /** The page the link is in. */
  source: string;
  /** As written. */
  target: string;
}

export interface PageRef {
  path: string;
  title: string;
  id: string | null;
  /** The page's `type`, or a record's kind, such as `dataset`. */
  type: string;
  /** When the file last changed, in milliseconds, as last indexed. */
  mtime?: number | null;
}

export interface TagCount {
  tag: string;
  count: number;
}

export interface IndexEntry {
  path: string;
  mtime: number | null;
  size: number;
}

export interface IndexedLink {
  /** As written in the page. */
  target: string;
  /** Lower case, without `.md` or `#heading`, for matching. */
  key: string;
  embed: boolean;
}

export interface IndexedPage {
  path: string;
  id: string | null;
  title: string;
  type: string;
  created: string | null;
  modified: string | null;
  mtime: number | null;
  size: number;
  tags: string[];
  links: IndexedLink[];
  /** The page as plain text, without Markdown syntax. */
  body: string;
}

/** Marks around matched words in a snippet, as sent by src-tauri/src/index.rs. */
export const MATCH_START = '\u0002';
export const MATCH_END = '\u0003';

export interface SearchHit {
  path: string;
  title: string;
  /** Text around the match, matched words between MATCH_START and MATCH_END. */
  snippet: string;
}

export interface PandocWordOptions {
  markdown: string;
  /** Where the `.docx` goes. */
  output: string;
  /** A CSL JSON file for `[@key]` citations. */
  bibliography?: string;
  /** A citation style (`.csl`) file. */
  csl?: string;
}

export type DeviceKind = 'desktop' | 'tablet';

/** An argument to a program: text as it is, or a vault path passed as a full path. */
export type ProgramArg = { kind: 'text'; value: string } | { kind: 'vault'; value: string };

export interface ProgramRun {
  /** Any text, used to stop the run. */
  id: string;
  /** A program on this computer, such as `python` or a full path. */
  program: string;
  args: readonly ProgramArg[];
  /** The vault folder it runs in. */
  cwd: string;
}

export interface ProgramResult {
  /** The exit code; null if stopped. */
  code: number | null;
  /** What it printed, up to 1 MB each. */
  stdout: string;
  stderr: string;
  stopped: boolean;
}

export interface ProgramRunner {
  /** Copy a user-selected script into a new vault file, without overwriting. Returns its SHA-256. */
  snapshotFile?(source: string, destination: string): Promise<string>;
  /** Runs a program; resolves when it ends or is stopped. Fails if it cannot be started. */
  run(run: ProgramRun): Promise<ProgramResult>;
  stop(id: string): Promise<void>;
}

export interface ImportedSlides {
  source: string;
  slides: { title: string; notes: string; image: string }[];
}
export interface MaterialFiles {
  /** Copies into a new vault folder. No overwrite; 64 MB per source. */
  importFile(source: string, folder: string): Promise<string>;
  /** Windows PowerPoint renders static slide images and extracts private notes. */
  importPowerPoint(source: string, folder: string): Promise<ImportedSlides>;
}
export interface AudienceFrame {
  title: string;
  body: string;
  image: string | null;
  background: string;
  foreground: string;
  accent: string;
  blank: boolean;
  strokes: { colour: string; width: number; points: [number, number][] }[];
}
export interface DisplayInfo {
  index: number;
  name: string;
}
export interface AudienceDisplay {
  monitors(): Promise<DisplayInfo[]>;
  open(frame: AudienceFrame, monitor: number): Promise<void>;
  update(frame: AudienceFrame): Promise<void>;
  close(): Promise<void>;
}

export interface VerifiedCopy {
  source: string;
  target: string;
  folder: string;
  size: number;
  sha256: string;
}
export interface FileTransfers {
  pickFolder(): Promise<string | null>;
  openFolder(folder: string): Promise<void>;
  openFile(copy: VerifiedCopy): Promise<void>;
  copy(id: string, source: string, folder: string): Promise<VerifiedCopy>;
  cancel(id: string): Promise<void>;
  verify(copy: VerifiedCopy): Promise<void>;
  reveal(copy: VerifiedCopy): Promise<void>;
  recycleSource(copy: VerifiedCopy): Promise<void>;
}

/** Handwriting to text, on the device. */
export interface HandwritingRecognizer {
  /** Whether the language model is on the device yet. */
  ready(): Promise<boolean>;
  /** Downloads the language model; resolves once it is there. */
  prepare(): Promise<void>;
  /** The text written in strokes, each a list of `[x, y, ms]`; empty if none is read. */
  recognise(strokes: readonly (readonly [number, number, number])[][]): Promise<string>;
}

/** A backup of a vault: a dated zip file. */
export interface BackupFile {
  /** Full path. */
  path: string;
  /** Such as `Lab vault backup 2026-10-28 1330.zip`. */
  name: string;
  size: number;
}

export interface VaultBackups {
  /**
   * Backs the open vault up into `folder` (a full path outside it), named
   * with `stamp`, leaving out each device's own files; then puts away older
   * backups beyond the newest `keep`.
   */
  backUp(folder: string, name: string, stamp: string, keep: number): Promise<BackupFile>;
  /** The vault `name`'s backups in `folder`, oldest first. */
  list(folder: string, name: string): Promise<BackupFile[]>;
  /** Unpacks a backup into a new folder beside it; resolves to that folder. */
  restore(path: string): Promise<string>;
}

/** Folders by full path, for choosing a vault inside the app. */
export interface FolderBrowser {
  /** Where to start: the device's shared storage. */
  readonly start: string;
  /** The folders inside one, by name and sorted, leaving out hidden ones. */
  folders(fullPath: string): Promise<string[]>;
  /** Makes a new folder; fails if it is there already. */
  makeFolder(fullPath: string): Promise<void>;
  /** Whether the app may read and write any folder; until then it can only ask. */
  hasAccess(): boolean;
  /** Opens the system screen to allow that. */
  askAccess(): void;
}

export interface VaultOwner {
  /** Full path of the vault folder. */
  root: string;
  /** Full path of the folder that was asked about. */
  folder: string;
  /**
   * - `selfVault`: the folder is a vault itself
   * - `benchwork`: it is a `.benchwork` folder or inside one, so it always
   *   belongs to the vault above
   * - `ancestor`: an ordinary folder inside a vault; it could open that
   *   vault or become a separate one
   */
  via: 'selfVault' | 'benchwork' | 'ancestor';
}

export interface VaultChange {
  /** Vault-relative paths that were created, changed, moved or removed. */
  paths: string[];
}

export interface FileInfo {
  size: number;
  /** Milliseconds since the Unix epoch, or null if unknown. */
  modified: number | null;
}

export interface WindowFrame {
  minimise(): Promise<void>;
  toggleMaximise(): Promise<void>;
  close(): Promise<void>;
  isMaximised(): Promise<boolean>;
  /** Moves the window with the pointer, from a press on the app's own top bars. */
  startDragging(): Promise<void>;
  /** Calls `listener` when the window is resized, such as when maximised. Returns a stop function. */
  onResized(listener: () => void): () => void;
}

export interface DirEntry {
  name: string;
  /** Vault-relative path. */
  path: string;
  isDir: boolean;
  size: number;
  /** Milliseconds since the Unix epoch, or null if unknown. */
  modified: number | null;
  /** When it was made, in milliseconds since the Unix epoch, or null if the system does not say. */
  created?: number | null;
}
