/**
 * The public module API. Modules in src/modules/<id>/ may import only from
 * here (enforced by ESLint), so the core can change behind it freely.
 *
 * Phase 0 offers sidebar panels, private storage and clean-up. Phase 2 adds
 * page types, commands, file handlers, and access to the vault and the app.
 * Phase 3 adds settings panels and citations. Phase 5 adds full-page views
 * and Pandoc. Block renderers and index hooks are added in the phases that
 * first need them.
 */
import type { CardEntry, CardKind } from '../sync/cards';
export { LabelStudio } from '../labels/load';
export { checklistItems, type ChecklistItem } from '../pages/checklist';
export { newLabelDesign, parseLabelDesign, labelFolder } from '../labels/model';
export { appLink, isShortCode, newShortCode } from '../links/appLinks';
export type { LabelDesign, LabelRow } from '../labels/model';
export type { LabelWorkspace } from '../labels/workspace';
export type { CardEntry, CardKind } from '../sync/cards';
export { CARD_KINDS } from '../sync/cards';
import type { ReactNode } from 'react';
import type { PdfDocument } from '../files/pdf';
import type { InkPoint, InkStroke, InkTool } from '../ink/inkFile';
import type {
  HttpRequest,
  HttpResponse,
  MaterialFiles,
  AudienceDisplay,
  AudienceFrame,
  ImportedSlides,
  FileTransfers,
  VerifiedCopy,
  DeviceKind,
  DirEntry,
  FileInfo,
  HandwritingRecognizer,
  ProgramArg,
  ProgramResult,
  ProgramRun,
  ProgramRunner,
  VaultChange,
} from '../platform/types';
import type { ModuleManifest } from '../modules/manifest';
import { PRESETS } from '../settings/appearance';
import type { Appearance } from '../settings/appearance';
export type { Appearance, ThemePreset } from '../settings/appearance';
export { defaultAppearance, parseAppearance } from '../settings/appearance';
export const themePresets = Object.entries(PRESETS).map(([id, preset]) => ({
  id,
  name: preset.name,
}));

export type {
  MaterialFiles,
  AudienceDisplay,
  AudienceFrame,
  ImportedSlides,
  FileTransfers,
  VerifiedCopy,
  HttpRequest,
  HttpResponse,
  DeviceKind,
  DirEntry,
  FileInfo,
  HandwritingRecognizer,
  ProgramArg,
  ProgramResult,
  ProgramRun,
  ProgramRunner,
  InkPoint,
  InkStroke,
  InkTool,
  ModuleManifest,
  VaultChange,
};
export { newStrokeId } from '../ink/inkFile';
/** Scratching out: whether a stroke is a scribble, for views that draw their own ink. */
export { isScribble } from '../ink/scratchOut';
export { AudienceSlide } from '../presentation/AudienceSlide';
export { NoteText, NoteTextEditor, noteWords, plainTextToMarkdown } from '../ui/NoteText';
export { AssistantActions } from '../ui/AssistantActions';
export type { PdfRender } from '../files/pdf';
export type { PdfDocument };

/** What a module's `index.ts` exports as its default. */
export interface ModuleDefinition {
  /**
   * Called when the module is switched on, or when a vault opens with it on.
   * Register everything through `ctx`; it is all removed again on switch-off.
   * If this throws, the module is marked as failed and the core carries on.
   */
  activate(ctx: ModuleContext): void | Promise<void>;
  /** Optional extra clean-up, run before everything registered is removed. */
  deactivate?(): void | Promise<void>;
}

/** Identity helper that gives a module definition its type. */
export function defineModule(definition: ModuleDefinition): ModuleDefinition {
  return definition;
}

/**
 * Cards the relay carries between the person's own devices in readable form,
 * beside the encrypted vault: a fly stock a scanned vial shows on the phone,
 * or a label design. Unavailable until Cloud sync is set up.
 */
export interface ModuleCards {
  /** Whether there is a relay to send to. */
  available(): boolean;
  put(kind: CardKind, id: string, value: unknown): Promise<void>;
  get<T>(kind: CardKind, id: string): Promise<T | null>;
  list(kind: CardKind, since?: number): Promise<CardEntry[]>;
  remove(kind: CardKind, id: string): Promise<void>;
}

export interface ModuleContext {
  readonly labelBluetooth: import('../platform/labelBluetooth').LabelBluetoothTransport | null;
  readonly appearance: { current(): Appearance; apply(value: Appearance): Promise<void> };
  readonly audience: AudienceDisplay | null;
  /** Large verified copies into user-selected external folders. Desktop only. */
  readonly fileTransfers: FileTransfers | null;
  readonly timers: ModuleTimers;
  readonly manifest: ModuleManifest;
  /** The device the app is running on. */
  readonly platform: DeviceKind;
  readonly views: ModuleViews;
  readonly pageTypes: ModulePageTypes;
  readonly commands: ModuleCommands;
  readonly files: ModuleFiles;
  readonly reading: ModuleReading;
  readonly citations: ModuleCitations;
  /** Pen writing: changing strokes as they are finished, and tools of its own. */
  readonly ink: ModuleInk;
  /** Running the person's own programs, such as Python scripts; null on the tablet. */
  readonly programs: ProgramRunner | null;
  /** The internet: reading from the sites named in manifest.json, and opening links. */
  readonly web: ModuleWeb;
  /** Readable cards carried to your own devices by the relay, such as fly stocks. */
  readonly cards: ModuleCards;
  /** Converting Markdown with Pandoc, if it is installed. Desktop only. */
  readonly pandoc: ModulePandoc;
  /** JSON files in `.benchwork/modules/<id>/`, the module's private folder. */
  readonly storage: ModuleStorage;
  /** Encrypted device-local JSON. Sign-in and private caches belong here, not in vault storage. */
  readonly deviceStorage: {
    read<T = unknown>(name: string): Promise<T | null>;
    write(name: string, data: unknown): Promise<void>;
    remove(name: string): Promise<void>;
  };
  /** The vault's files. Modules keep their files in normal vault folders. */
  readonly vault: ModuleVault;
  /** Full-text search of the vault's pages and records, as the search panel does. */
  readonly search: ModuleSearch;
  /** Tools a module offers the assistant, and the tools all modules offer. */
  readonly assistant: ModuleAssistant;
  /** Pages, links and messages in the app. */
  readonly app: ModuleApp;
  readonly log: ModuleLogger;
  /** Runs `fn` when the module is switched off, for timers and listeners. */
  onDispose(fn: () => void): void;
}

export interface TimerProviderSpec {
  id: string;
  start(name: string, milliseconds: number): void;
}
export interface ModuleTimers {
  register(spec: TimerProviderSpec): Disposable;
  /** False if no timer module is active. Uses the same timers shown on Home. */
  start(name: string, milliseconds: number): boolean;
}

// ---- Page types ----

export interface ModulePageTypes {
  register(spec: PageTypeSpec): Disposable;
}

/**
 * A kind of page, named by its frontmatter `type`. Its fields show in the
 * page's Properties; with the module off, the page is an ordinary page and
 * its properties are kept as they are.
 */
export interface PageTypeSpec {
  /** Optional companion shown beside this type’s editor. */
  renderAside?: (path: string) => ReactNode;
  /** The frontmatter `type` value, such as `experiment`. */
  type: string;
  /** Shown in menus, as in "New experiment". */
  name: string;
  /** The properties pages of this type have, in the order shown. */
  fields: PropertyField[];
  /** What a new page of this type starts with. */
  create?: (info: NewPageInfo) => NewPageContent | Promise<NewPageContent>;
}

export type PropertyKind =
  /** One line of text. */
  | 'text'
  /** A day, written `YYYY-MM-DD`. */
  | 'date'
  /** One of `options`. */
  | 'choice'
  /** Several short values, such as genotypes. */
  | 'list'
  /** A link to one page or record, written `[[Name]]`. */
  | 'link'
  /** Links to several pages or records. */
  | 'links';

export interface PropertyField {
  /** The frontmatter key. */
  key: string;
  label: string;
  kind: PropertyKind;
  /** For `choice`. */
  options?: string[];
  /** For `link` and `links`: pages of this type are offered first, such as `protocol`. */
  linkType?: string;
}

export interface NewPageInfo {
  /** Where the page is being made. */
  folder: string;
  title: string;
  now: Date;
}

export interface NewPageContent {
  /** Frontmatter keys besides `id`, `type` and `created`, which the core sets. */
  properties?: Record<string, unknown>;
  /** Markdown after the frontmatter. */
  body?: string;
}

// ---- Commands ----

export interface ModuleCommands {
  register(spec: CommandSpec): Disposable;
}

export type CommandPlace =
  /** The sidebar's New menu, beside New notebook. */
  | 'new'
  /** The menu of each notebook and section. */
  | 'folder';

export interface CommandSpec {
  /** Must start with the module id and a dot, such as `research.newProject`. */
  id: string;
  title: string;
  /** Menus it appears in, besides the command list (Ctrl+K). */
  places?: CommandPlace[];
  run(target: CommandTarget): void | Promise<void>;
}

export interface CommandTarget {
  /** The notebook or section it was chosen from, or null. */
  folder: string | null;
}

// ---- File handlers ----

export interface ModuleFiles {
  downloadPaper(url: string, zoteroKey?: string): Promise<Uint8Array>;
  /**
   * Opens a paper's page in a BenchWork browser window, where the person
   * downloads the PDF themselves, signed in as in any browser; resolves with
   * that PDF. For publishers that refuse downloadPaper. Null where the device
   * has no such window.
   */
  readonly browseForPaper: ((url: string) => Promise<Uint8Array>) | null;
  importFile(source: string, folder: string): Promise<string>;
  importPowerPoint(source: string, folder: string): Promise<ImportedSlides>;
  register(spec: FileHandlerSpec): Disposable;
  /** Opens a PDF's bytes for drawing its pages, with pdf.js. */
  openPdf(bytes: Uint8Array): Promise<PdfDocument>;
}

/** A source selection, kept independent of any particular reference manager. */
export interface PdfExcerpt {
  figure?: string;
  path: string;
  page: number;
  highlightId: string;
  text: string;
}

export interface ReadingAction {
  id: string;
  title: string;
  run(excerpt: PdfExcerpt): void | Promise<void>;
}

export interface ModuleReading {
  register(spec: ReadingAction): Disposable;
  actions(): readonly ReadingAction[];
  subscribe(listener: () => void): Disposable;
  /** Requested source page when opening a PDF link. */
  highlight(path: string): string | null;
  page(path: string): number | null;
}

/** Shows files of a custom type when they are opened from the sidebar. */
export interface FileHandlerSpec {
  fallback?: boolean;
  /** Must start with the module id and a dot. */
  id: string;
  /** File endings it handles, lower case, such as `.dataset.yaml`. */
  extensions: string[];
  /** What these files are called, such as "Dataset". */
  name: string;
  /**
   * The view watches the file itself, so the app keeps it open when the
   * file changes on disk instead of starting it afresh. For editors that
   * save the file.
   */
  watchesFile?: boolean;
  /** Gives this editor the main area without the note side panel. */
  hideSidePanel?: boolean;
  /** Shows the pen tools above the view, for views written on with the pen. */
  penTools?: boolean;
  render: (file: { path: string }) => ReactNode;
}

// ---- Vault and app ----

/**
 * Reading and writing vault files. Paths are vault-relative with `/`.
 * This interface has no deletion methods. Verified-copy source cleanup is
 * a separate desktop capability and requires an explicit user action.
 */
export interface ModuleVault {
  listDir(path: string): Promise<DirEntry[]>;
  exists(path: string): Promise<boolean>;
  readText(path: string): Promise<string>;
  /** Replaces a file safely, via a temporary file. */
  writeText(path: string, text: string): Promise<void>;
  /** A file's bytes, such as a spreadsheet. Files over 64 MB fail with TooLarge. */
  readBytes(path: string): Promise<Uint8Array>;
  /** Replaces a file with bytes, safely like writeText. */
  writeBytes(path: string, data: Uint8Array): Promise<void>;
  /**
   * Keeps a recovery copy of a file in BenchWork's snapshots before it is
   * changed, as the core does for pages. Files over 64 MB are not copied.
   */
  keepSnapshot(path: string): Promise<void>;
  /** Creates a file, failing if one is already there. */
  createNew(path: string, text: string): Promise<void>;
  ensureDir(path: string): Promise<void>;
  /** A free file name in `folder`: `base` + `ext`, or `base 2` + `ext`, and so on. */
  freeName(folder: string, base: string, ext: string): Promise<string>;
  /** A record's values, from `<name>.<kind>.yaml`. `error` says why it could not be read. */
  readRecord(path: string): Promise<RecordData>;
  /**
   * Sets top-level keys in a record, keeping its comments and order; null
   * removes a key. Refuses a record that could not be read.
   */
  updateRecord(path: string, changes: Record<string, unknown>): Promise<void>;
  /**
   * Creates `<folder>/<name>.<kind>.yaml` under a free name, with an `id`
   * and `created` time before `data`. Returns its path.
   */
  createRecord(
    folder: string,
    name: string,
    kind: string,
    data: Record<string, unknown>,
  ): Promise<string>;
  /** Size and time of a vault file, or of a full path outside the vault with `external`. */
  fileInfo(path: string, external?: boolean): Promise<FileInfo>;
  /** SHA-256 as lower-case hex. `external` as for fileInfo. */
  hashFile(path: string, external?: boolean): Promise<string>;
  /** Asks the user to choose files. Full paths; empty if cancelled. */
  pickFiles(options: { title: string; multiple: boolean }): Promise<string[]>;
  /** The vault path of a full path, or null if it is outside the vault. */
  vaultPathOf(fullPath: string): string | null;
  /** A URL an <img> can show a vault file from, or null if there is none. */
  fileUrl(path: string): string | null;
  /** Calls `listener` when vault files change. Stopped when the module is switched off. */
  watch(listener: (change: VaultChange) => void): Disposable;
}

export interface RecordData {
  data: Record<string, unknown>;
  error: string | null;
}

/** A page or record in the vault, from the search index. */
export interface VaultItem {
  path: string;
  title: string;
  /** The frontmatter `type`, or the record kind, such as `dataset`. */
  type: string;
  /** When the file last changed, in milliseconds, or null if not known. */
  changed: number | null;
}

/** One thing to choose from in `ModuleApp.choose`. */
export interface ChoiceOption {
  value: string;
  label: string;
  /** A little more, such as the folder it is in. */
  hint?: string;
}

export interface VaultGraph {
  nodes: { id: string; path: string; title: string; kind: 'note' | 'document'; tags: string[] }[];
  edges: { source: string; target: string }[];
  warnings: string[];
}

export interface FileReturnView {
  id: string;
  label: string;
  param?: string;
}

export interface ModuleApp {
  /** Save before navigation or shutdown. Throw to keep the editor open. */
  beforeLeave(save: () => Promise<void>): Disposable;
  /** Notes, documents, tags and resolved links, read from the current vault. */
  graph(): Promise<VaultGraph>;
  /**
   * Opens a page in the editor, or another file in its viewer. With
   * `heading`, the editor goes to the first heading with that text.
   */
  open(path: string, options?: { heading?: string; returnTo?: FileReturnView }): Promise<void>;
  /** Creates a notebook (with `folder` empty) or a section. Returns its path, or null. */
  createFolder(folder: string, title: string): Promise<string | null>;
  /**
   * Creates a page, optionally of a registered type. Set background to keep the current editor open. With
   * `content`, the page starts with that, instead of a typed page's usual
   * start. Returns its path, or null.
   */
  createPage(
    folder: string,
    title: string,
    type?: string,
    content?: NewPageContent,
    options?: { background?: boolean },
  ): Promise<string | null>;
  /** The page open in the editor, or null. */
  openPage(): string | null;
  /**
   * Inserts text at the cursor, optionally followed by a Pandoc citation (its inner text).
   * False if no page is open in the editor.
   */
  insertText(text: string, citation?: string): boolean;
  /** Every item with dates, from every schedule source, for the planner. */
  scheduled(): Promise<ScheduledItem[]>;
  /** Gives an item new dates, through the source it came from. */
  reschedule(key: string, start: string, end: string): Promise<void>;
  /**
   * Calls `listener` when what scheduled() gives may have changed: a source
   * came or went, or one says its items changed.
   */
  watchScheduled(listener: () => void): Disposable;
  /** Today's daily page, made if there is none yet; null if no vault is open. */
  todayPage(): Promise<string | null>;
  /**
   * Adds Markdown, such as a checklist line, to the end of a page, or with
   * `under` to the end of the section under that `## ` heading (made at the
   * end of the page if it is not there). An open page is saved first, and
   * shows the addition straight away.
   */
  appendToPage(path: string, markdown: string, options?: { under?: string }): Promise<void>;
  /**
   * Changes a page's text: `change` gets it as saved and gives it back
   * changed. An open page is saved first, and shows the change straight away.
   */
  changePage(path: string, change: (text: string) => string): Promise<void>;
  /** The daily page for `day` (`YYYY-MM-DD`), made if there is none yet; null if no vault is open. */
  dayPage(day: string): Promise<string | null>;
  /** Opens a module's full-page view, with an optional parameter such as a page path. */
  openView(id: string, param?: string): Promise<void>;
  /** A page's properties (its frontmatter keys), or null if they cannot be read. */
  pageProperties(path: string): Promise<Record<string, unknown> | null>;
  /**
   * Sets or (with null) removes properties of a page, leaving the rest of it
   * exactly as it is. Saved straight away, also when the page is open.
   */
  setPageProperties(path: string, changes: Record<string, unknown>): Promise<void>;
  /** Asks the user for a line of text, such as a name. Null if cancelled. */
  askText(options: { title: string; label: string; initial?: string }): Promise<string | null>;
  /**
   * Asks the person to choose one of `options`, such as a paper or a map,
   * with a box to narrow the list. Resolves to its value, or null if cancelled.
   */
  choose(options: {
    title: string;
    label: string;
    options: readonly ChoiceOption[];
  }): Promise<string | null>;
  /**
   * Asks the person, in BenchWork's own dialog, whether to move a file to the
   * Recycle Bin, and moves it if they say yes. Resolves to whether it went.
   * Modules cannot delete files any other way.
   */
  askToRecycle(options: { path: string; name: string }): Promise<boolean>;
  /**
   * Renames a notebook, section or page, keeping links to it working.
   * Returns its new path, or null if it could not be renamed.
   */
  renameItem(path: string, title: string): Promise<string | null>;
  /**
   * Moves a page or section into another folder, keeping links to it
   * working. Returns its new path, or null if it could not be moved.
   */
  moveItem(path: string, folder: string): Promise<string | null>;
  /** Shows a short message. */
  notify(message: string): void;
  /** Plays the timer cue using this device's current theme, volume and sound setting. */
  timerAlert(): void;
  /** Every page and record, by path. */
  items(): Promise<VaultItem[]>;
  /** Items linking to `path`. */
  linksTo(path: string): Promise<VaultItem[]>;
  /** What to write between `[[` and `]]` to link to `path`. */
  linkTarget(path: string): Promise<string>;
  /** The path a link means, seen from `from`, or null if it points at nothing. */
  resolveLink(target: string, from: string | null): Promise<string | null>;
}

export interface ModuleViews {
  hasPageView(id: string): boolean;
  registerSidebarPanel(spec: SidebarPanelSpec): Disposable;
  /** The module's own options, shown under it in Settings > Modules while it is on. */
  registerSettingsPanel(spec: SettingsPanelSpec): Disposable;
  /** A view filling the main area, opened with app.openView, such as a timeline. */
  registerPageView(spec: PageViewSpec): Disposable;
  /**
   * A widget, such as tasks due today or a timer, which people place on
   * Home, under the notebooks, or beside pages.
   */
  registerWidget(spec: WidgetSpec): Disposable;
  /**
   * Brings one of the module's own widgets into view: chooses its tab, and
   * opens the side panel if it is there. A widget in no dock goes to the
   * right side, top.
   */
  showWidget(id: string): Promise<void>;
  /** Marks on the calendar, such as tasks due or planned dates. */
  registerCalendarSource(spec: CalendarSourceSpec): Disposable;
  /** Things with dates for the planner's chart, such as tasks or planned pages. */
  registerScheduleSource(spec: ScheduleSourceSpec): Disposable;
  /**
   * Opens `benchwork://<kind>/<code>` links, such as a QR code scanned on a
   * label. One handler per kind.
   */
  registerLinkHandler(spec: LinkHandlerSpec): Disposable;
}

export interface LinkHandlerSpec {
  /** Must start with the module id and a dot. */
  id: string;
  /** The first part of the link, lower-case letters, such as `s`. */
  kind: string;
  /** Called with the link's 8-character code, already checked and upper-case. */
  open(code: string): void;
}

/** Something with dates, as a bar on the planner's chart. */
export interface ScheduledItem {
  /** Unique: its source's id, a colon, then the source's own key. */
  key: string;
  title: string;
  /** The page it is written in, opened by a click. */
  path: string;
  /** `YYYY-MM-DD`; `end` is the last day, included. */
  start: string;
  end: string;
  milestone: boolean;
  /** 0 to 1. */
  progress: number;
  done: boolean;
  /** Who it is for, if anyone. */
  person: string | null;
  /** 1 (highest) to 5 (lowest), or null. */
  priority: number | null;
  /** The notebook it is in, for grouping. */
  notebook: string;
  /** Keys of the items it waits for. */
  after: string[];
  /** The key of the item it is part of, as a subtask. */
  parent: string | null;
  /** Its dates come from its parts, so it is not moved by itself. */
  summary?: boolean;
}

export interface ScheduleSourceSpec {
  /** Must start with the module id and a dot; every key it gives starts with it and a colon. */
  id: string;
  /** What its items are, such as "Tasks". */
  title: string;
  items(): Promise<ScheduledItem[]>;
  /** Writes new dates for one of its items. */
  move(key: string, start: string, end: string): Promise<void>;
  /** Calls `listener` when its items change, if it can tell. Returns a stop function. */
  subscribe?(listener: () => void): () => void;
}

export interface WidgetSpec {
  /** Must start with the module id and a dot. */
  id: string;
  /** Its heading, and its tab's name. */
  title: string;
  /** A small icon, about 17 pixels; the first letter of the title if left out. */
  icon?: ReactNode;
  /** Takes two columns on Home where there is room. */
  wide?: boolean;
  /**
   * Where it shows until someone moves it: a card on Home, a tab beside
   * pages, both, or neither (only once added).
   */
  starts?: { home?: boolean; side?: boolean };
  /** `page` is the open page's path, or null when none is open. */
  render: (page: string | null) => ReactNode;
}

/** Something to show on a day of the calendar. */
export interface CalendarMark {
  /** `YYYY-MM-DD`. */
  date: string;
  title: string;
  /** What a click opens, if anything. */
  path?: string;
  /** Shown as a coloured dot: a section colour name, such as `blue`. */
  colour?: string;
}

export interface CalendarSourceSpec {
  /** Must start with the module id and a dot. */
  id: string;
  /** What its marks are, such as "Tasks due". */
  title: string;
  /** Marks for days from `from` to `to`, both `YYYY-MM-DD` and included. */
  marks(from: string, to: string): Promise<CalendarMark[]>;
}

export interface PageViewSpec {
  /** A workspace that uses the full main area without the note side panel. */
  hideSidePanel?: boolean;
  /** Must start with the module id and a dot. */
  id: string;
  /** Shown at the top of the view. */
  title: string;
  /** `param` is what openView was given, such as the page the view is about. */
  render: (param: string | null) => ReactNode;
  /**
   * Listed under Tools in the sidebar and on Home, opened without a
   * parameter. Left out for views about one page, such as a mind map.
   */
  tool?: {
    icon: ReactNode;
    /** A few words on what it is for, shown on Home. */
    hint: string;
  };
  /**
   * A button at the top of every page, opening the view about that page,
   * such as its mind map. The view's title is the button's label.
   */
  pageButton?: { icon: ReactNode };
}

// ---- Pandoc ----

export interface ModulePandoc {
  /** Pandoc's version, such as `3.5`, or null if it cannot be found. */
  version(): Promise<string | null>;
  /**
   * Converts Markdown to a Word file at `output` (a vault path ending
   * `.docx`), formatting `[@key]` citations from `bibliography` (a CSL JSON
   * file in the vault) in the style of `csl`, if given. Images are found
   * relative to the vault folder.
   */
  toWord(options: {
    markdown: string;
    output: string;
    bibliography?: string;
    csl?: string;
  }): Promise<void>;
}

export interface SettingsPanelSpec {
  /** Must start with the module id and a dot. */
  id: string;
  render: () => ReactNode;
}

// ---- Ink ----

export interface ModuleInk {
  /**
   * Makes `element` a place to write with the pen, using the app's pen
   * tools, stroke filters and module tools, as in drawings on pages. The
   * element must have a size; strokes are in its CSS pixels. Removed when
   * the module is switched off, or with `dispose`.
   */
  attach(element: HTMLElement, options: InkAttachOptions): InkAttachment;
  /** The device's handwriting to text, such as on the tablet; null where there is none. */
  readonly handwriting: HandwritingRecognizer | null;
  /** A drawing's strokes and any text read from them, or null if the file cannot be read. */
  read(path: string): Promise<{ strokes: InkStroke[]; recognisedText: string | null } | null>;
  /**
   * Strokes drawn as a PNG on white, as they look on a light page, for
   * sending handwriting to be read. Null when there are no strokes.
   */
  picture(
    strokes: readonly InkStroke[],
  ): { mediaType: 'image/png'; data: string; width: number; height: number } | null;
  /**
   * Reads the text in drawings on pages, shortly after writing stops; the
   * core saves it in the drawing's file, where search finds it. The first
   * registered is used.
   */
  registerRecogniser(spec: InkRecogniserSpec): Disposable;
  /** Changes each stroke as it is finished, such as straightening a line. */
  registerStrokeFilter(spec: StrokeFilterSpec): Disposable;
  /** A tool beside the pen, highlighter and eraser, such as a lasso. */
  registerTool(spec: InkToolSpec): Disposable;
}

export interface InkRecogniserSpec {
  /** Must start with the module id and a dot. */
  id: string;
  /** The text written in strokes; empty if none. */
  recognise(strokes: readonly InkStroke[]): Promise<string>;
}

export interface InkAttachOptions {
  strokes: readonly InkStroke[];
  /** The strokes after each change, to save. */
  onChange: (strokes: InkStroke[]) => void;
  /** False for ink that can only be read. */
  editable?: boolean;
}

export interface InkAttachment extends Disposable {
  /** Shows strokes changed elsewhere. */
  setStrokes(strokes: readonly InkStroke[]): void;
  setEditable(editable: boolean): void;
}

export interface StrokeFilterSpec {
  /** Must start with the module id and a dot. */
  id: string;
  /**
   * The stroke as it should be kept: the same one, a new one with the same
   * id, or null for none, as when the stroke was a gesture.
   */
  filter: (stroke: InkStroke, info: StrokeFilterInfo) => InkStroke | null;
}

export interface StrokeFilterInfo {
  /** The pen stayed still for a moment before it lifted. */
  held: boolean;
  /** The drawing's other strokes. */
  others: readonly InkStroke[];
  /** Removes other strokes from the drawing, such as those scribbled over. */
  erase: (ids: readonly string[]) => void;
}

/** A point on a drawing, in CSS pixels from its top left. */
export interface InkToolPoint {
  x: number;
  y: number;
}

/** One drawing, as a tool sees it while the pen is on it. */
export interface InkToolArea {
  /** The drawing's strokes now. */
  strokes(): readonly InkStroke[];
  /** Replaces the strokes, shows them and saves the drawing. */
  setStrokes(strokes: readonly InkStroke[]): void;
  /** Shows strokes without saving, while something is being dragged. */
  previewStrokes(strokes: readonly InkStroke[]): void;
  /** A layer over the drawing for the tool's own marks, in CSS pixels; cleared by clearOverlay. */
  readonly overlay: CanvasRenderingContext2D;
  clearOverlay(): void;
  /** The drawing's element, for buttons the tool shows beside a selection. */
  readonly element: HTMLElement;
  /** Puts typed text in the page below the drawing; missing where there is no page, as on a PDF. */
  readonly addText?: (text: string) => void;
  /** The drawing's file in the vault, where it has one. */
  readonly file?: string;
}

export interface InkToolSpec {
  /** Must start with the module id and a dot. */
  id: string;
  /** Shown as the tool button's tooltip and read out by screen readers. */
  title: string;
  /** A small icon for the button, about 17 pixels. */
  icon: ReactNode;
  down(area: InkToolArea, point: InkToolPoint): void;
  move(area: InkToolArea, point: InkToolPoint): void;
  up(area: InkToolArea, point: InkToolPoint): void;
  /** Another tool was chosen, or the drawing closed: put away anything shown. */
  end?(area: InkToolArea): void;
}

// ---- Citations ----

/**
 * Citations are written `[@key]` in pages (Pandoc's form). A module that
 * knows a reference library says what each key is; without one, citations
 * show as their keys. One module provides citations at a time.
 */
export interface ModuleCitations {
  register(spec: CitationProviderSpec): Disposable;
  /** Asks open pages to redraw their citations, such as after the library changed. */
  refresh(): void;
  /** The provider's library file (a vault path), for formatting citations, or null. */
  bibliography(): string | null;
}

export interface CitationProviderSpec {
  /** Must start with the module id and a dot. */
  id: string;
  /** The work behind a key, or null if the library does not have it. */
  describe(key: string): CitedWork | null;
  /** Works for the `[@` menu, best first; may wait for the library to load. */
  suggest(query: string): CitationChoice[] | Promise<CitationChoice[]>;
  /** Called when a citation is clicked: opens the key's note. */
  open(key: string): void | Promise<void>;
  /** The library file as a vault path, such as for Pandoc, or null if there is none. */
  bibliography?(): string | null;
}

export interface CitedWork {
  /** For the chip, such as `Smith et al. 2024`. */
  short: string;
  /** For the tooltip: the full reference. */
  full: string;
}

export interface CitationChoice {
  key: string;
  label: string;
  /** A second line, such as the title. */
  detail: string;
}

export interface SidebarPanelSpec {
  /** Must start with the module id and a dot, such as `references.library`. */
  id: string;
  title: string;
  render: () => ReactNode;
}

export interface ModuleWeb {
  /** Microsoft API requests to HTTPS hosts declared in the manifest. */
  request(request: HttpRequest): Promise<HttpResponse>;
  /**
   * Reads a web address's text, such as a search's JSON. Only https
   * addresses on the sites the manifest lists under "network"; others fail.
   */
  getText(url: string): Promise<string>;
  /** Opens a web address in the device's browser. */
  open(url: string): Promise<void>;
  /**
   * The standard fetch, limited to https and the sites the manifest lists, so
   * a library such as an API client can stream through it.
   */
  fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>;
}

/** A match from the vault's full-text search. */
export interface SearchResult {
  path: string;
  title: string;
  /** Plain text around the match. */
  snippet: string;
}

export interface ModuleSearch {
  /** Pages and records matching `query`, best first; empty for a blank query. */
  query(query: string, limit?: number): Promise<SearchResult[]>;
}

/** A vault file an assistant tool read, so the answer can link back to it. */
export interface AssistantSource {
  path: string;
  title: string;
  /** A PDF page, counted from 1. */
  page?: number;
  /** A heading in the page, for opening it there. */
  heading?: string;
}

/** What an assistant tool hands back to the model. */
export interface AssistantToolResult {
  /** Plain text for the model to read. */
  text: string;
  /** The files that text came from. */
  sources?: AssistantSource[];
}

/**
 * A job a module offers the assistant, such as finding a fly stock. Tools
 * only read: anything that would change a file is offered to the person as a
 * suggestion instead, never done by a tool.
 */
export interface AssistantToolSpec {
  /** Must start with the module id and a dot, such as `flyroom.findStock`. */
  id: string;
  /** Short, for the person: "Find fly stocks". */
  title: string;
  /** For the model: what the tool does and when to use it. */
  description: string;
  /** JSON Schema properties of its input, such as `{ query: { type: 'string' } }`. */
  input: Record<string, { type: 'string' | 'number' | 'boolean'; description?: string }>;
  /** Which of `input` must be given. */
  required?: string[];
  run(input: Record<string, unknown>): Promise<AssistantToolResult>;
}

/** Something sent to the assistant along with a question. */
export type AssistantAttachment =
  | {
      kind: 'image';
      /** What it is, for the person and the model: "Handwriting, 3 March". */
      title: string;
      /** The vault file it was made from, such as the drawing, so the answer can link to it. */
      path: string;
      mediaType: 'image/png' | 'image/jpeg';
      /** The image, base64 encoded, without a `data:` prefix. */
      data: string;
    }
  | {
      kind: 'pdf';
      title: string;
      /** The PDF in the vault, read when the question is sent. */
      path: string;
    }
  | {
      kind: 'page';
      title: string;
      /** A page or other text file in the vault, read when the question is sent. */
      path: string;
    };

/** A question for the assistant, made by an action. */
export interface AssistantRequest {
  /** Everything the assistant is told, which can be long. */
  question: string;
  /**
   * A short line for the person, shown instead of the full question, such
   * as 'Add "Drs reporter" to the map "Immunity"'.
   */
  brief?: string;
  /**
   * How to go about it, sent after the question but never shown in the
   * box, so a question the person finishes stays short.
   */
  guidance?: string;
  attach?: AssistantAttachment[];
  /**
   * For an answer the module shows itself, such as cards for a mind map:
   * the assistant answers with JSON matching `schema` (a JSON Schema object
   * whose objects all set `additionalProperties: false`), and `use` gets it.
   * Without this the answer is shown in the assistant's panel as usual.
   */
  answer?: {
    /** A few words on what the answer is, for the model: "the lab note". */
    describe: string;
    schema: Record<string, unknown>;
    /**
     * Gets the answer. Returns nothing when the module shows it itself, or a
     * suggestion for the assistant's panel to show with its choices.
     */
    use(
      answer: unknown,
    ): AssistantSuggestion | undefined | Promise<AssistantSuggestion | undefined>;
  };
}

/** An answer shown in the assistant's panel for the person to accept, or not. */
export interface AssistantSuggestion {
  /** What would be added, as Markdown. */
  preview: string;
  /** Words the person should check, such as handwriting that could not be read. */
  check?: string[];
  /**
   * Things to tick, all ticked to start with, such as claims for the
   * Evidence Shelf. The choices then get the indexes of those ticked.
   */
  pick?: { label: string; items: string[] };
  /** Each choice adds it somewhere; the first is the main one. */
  choices: {
    label: string;
    /**
     * Resolves to the page it went into, which the panel offers to open.
     * `chosen` is the indexes ticked in `pick`, or every index without one.
     */
    run(chosen: number[]): Promise<string | null>;
  }[];
}

/** What an action is about: a file, and anything more the place hands over. */
export interface AssistantTarget {
  path: string;
  /** Such as a lasso selection or a chosen map. */
  data?: Record<string, unknown>;
}

/**
 * A visible option such as "Summarise with Morgan". It shows, through
 * `AssistantActions`, only while a module that answers questions (the AI
 * module) is on; otherwise it is hidden and nothing else changes.
 */
export interface AssistantActionSpec {
  /** Must start with the module id and a dot. */
  id: string;
  /** The button's text, short: "Make a lab note". */
  label: string;
  /** The place it shows, named by the module that shows it, such as `ink` or `reference`. */
  where: string;
  /** Hidden for targets it does not suit. Shown for every target if left out. */
  shows?(target: AssistantTarget): boolean;
  /**
   * The question always waits in the box for the person to finish first,
   * as for "Draft from my notes…", where they say what to draft.
   */
  typeFirst?: boolean;
  /**
   * The question to ask, built when the action is chosen; null when the
   * person cancels on the way, such as when choosing a paper.
   */
  ask(target: AssistantTarget): AssistantRequest | null | Promise<AssistantRequest | null>;
}

/** A request on its way to the module that answers it. */
export interface AssistantRun extends AssistantRequest {
  /** The action's label, shown as the question's heading. */
  label: string;
  /** Let the person change the question before it is sent. */
  edit: boolean;
}

/** The module that answers actions' questions. Only one: the first to register. */
export interface AssistantHandlerSpec {
  /** Must start with the module id and a dot. */
  id: string;
  /** The assistant's name, for menus of several actions: "Morgan". */
  name: string;
  run(request: AssistantRun): Promise<void>;
  /**
   * Whether the assistant may see this vault file. Files it may not, such as
   * those in private folders, have no options shown and are left out of
   * every tool's answer. Everything is readable if left out.
   */
  readable?(path: string): boolean;
}

export interface ModuleAssistant {
  register(spec: AssistantToolSpec): Disposable;
  /** Every tool registered by modules that are on. */
  tools(): readonly AssistantToolSpec[];
  /** Offers a visible option. Hidden while no module answers questions. */
  action(spec: AssistantActionSpec): Disposable;
  /** The actions for a place and target that can run now; empty while no module answers. */
  actions(where: string, target: AssistantTarget): readonly AssistantActionSpec[];
  /** Runs an action: builds its question and hands it to the answering module. */
  run(id: string, target: AssistantTarget, options?: { edit?: boolean }): Promise<void>;
  /** Answers actions' questions. For the AI module. */
  handle(spec: AssistantHandlerSpec): Disposable;
  /** The answering assistant's name, or null while none is on. */
  name(): string | null;
  /**
   * Whether the answering assistant may see this vault file. Tools must
   * leave out anything from files it may not, such as private folders, and
   * list every file they draw on in their sources.
   */
  readable(path: string): boolean;
  /** Called when actions or the answering module come or go. */
  subscribe(listener: () => void): Disposable;
}

export interface ModuleStorage {
  /** Reads `<name>` (a plain file name such as `state.json`); null if it does not exist. */
  read<T = unknown>(name: string): Promise<T | null>;
  write(name: string, data: unknown): Promise<void>;
}

export interface ModuleLogger {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

export interface Disposable {
  dispose(): void;
}
