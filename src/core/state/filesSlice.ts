import type { FileReturnView } from '../api';
import {
  checkLinkedFile,
  readLinkRecord,
  type LinkCheck,
  type LinkRecord,
} from '../files/linkedFiles';
import { EMBED_ROWS } from '../editor/fileEmbed';
import { parseCsv, type TableData } from '../files/csv';
import { fileKind } from '../files/fileKinds';
import { readSpreadsheet } from '../files/spreadsheet';
import { isPage } from '../notebooks/notebookTree';
import { embedPath } from '../pages/attachments';
import { baseName } from '../platform';
import { describeError, type StoreContext } from './context';
import { rebasePath } from './treeSlice';

/** Files bigger than this are not read for a preview. */
export const PREVIEW_LIMIT_BYTES = 64 * 1024 * 1024;

/** A module's full-page view, open in the main area. */
export interface OpenModuleView {
  id: string;
  param: string | null;
}

export interface FilesSlice {
  editorSaves: readonly (() => Promise<void>)[];
  registerEditorSave: (save: () => Promise<void>) => { dispose(): void };
  saveEditors: () => Promise<boolean>;
  /** A file that is not a page, open in its viewer in the main area. */
  openFile: string | null;
  fileReturnView: FileReturnView | null;
  /** A module's full-page view, open in the main area instead of a page or file. */
  moduleView: OpenModuleView | null;
  /** Opens a module's view, saving and closing the open page first. */
  openModuleView: (id: string, param?: string | null) => Promise<void>;
  closeModuleView: () => void;
  /** Goes up when the open file changes on disk, so its viewer reads it again. */
  fileVersion: number;
  /**
   * Opens a page in the editor, or any other file in its viewer. With
   * `heading`, the editor goes to the first heading with that text.
   */
  openPath: (path: string, heading?: string, returnTo?: FileReturnView) => Promise<void>;
  /** A heading the editor should go to once the page it is in opens. */
  revealHeading: string | null;
  clearRevealHeading: () => void;
  /** Moves the open page's editor to the first heading with this text. */
  goToHeading: (heading: string) => void;
  closeFile: () => Promise<boolean>;
  /** After a rename or move, keeps the open file pointing at it. */
  fileMoved: (from: string, to: string) => void;
  /** A vault file's bytes for a preview; fails with TooLarge over PREVIEW_LIMIT_BYTES. */
  readFileBytes: (path: string) => Promise<Uint8Array>;
  readFileText: (path: string) => Promise<string>;
  /** A URL an <img> can show a vault file from. */
  fileUrl: (path: string) => string | null;
  /** Opens a file in the program the computer uses for it; null where there is none (the tablet). */
  openInSystem: ((path: string) => Promise<void>) | null;
  /** The first rows of an embedded table, `![[day7.csv]]`; null if it cannot be read. */
  embedTable: (target: string) => Promise<TableData | null>;
  /** A link record's contents; null if it cannot be read. */
  readLinkRecord: (path: string) => Promise<LinkRecord | null>;
  /** Checks the file a link record points at is still the one that was linked. */
  checkLinkedFile: (record: LinkRecord) => Promise<LinkCheck>;
}

export function createFilesSlice(ctx: StoreContext): FilesSlice {
  const { platform, set, get } = ctx;

  let stopWatching: (() => void) | null = null;

  ctx.onVault({
    opened: () => {
      stopWatching = platform.watch((change) => {
        const open = get().openFile;
        if (open !== null && change.paths.includes(open)) {
          set({ fileVersion: get().fileVersion + 1 });
        }
      });
    },
    closing: () => {
      stopWatching?.();
      stopWatching = null;
    },
    closed: () => {
      set({ openFile: null, moduleView: null, fileReturnView: null });
    },
  });

  return {
    editorSaves: [],
    registerEditorSave: (save) => {
      set({ editorSaves: [...get().editorSaves, save] });
      return {
        dispose: () => {
          set({ editorSaves: get().editorSaves.filter((s) => s !== save) });
        },
      };
    },
    saveEditors: async () => {
      try {
        for (const save of get().editorSaves) await save();
        return true;
      } catch {
        return false;
      }
    },
    openFile: null,
    moduleView: null,
    fileReturnView: null,
    fileVersion: 0,
    revealHeading: null,

    openModuleView: async (id, param = null) => {
      if (get().status.kind !== 'open') return;
      await get().showView('files');
      if (!(await get().closePage())) return;
      set({ openFile: null, moduleView: { id, param } });
    },

    closeModuleView: () => {
      set({ moduleView: null });
    },

    openPath: async (path, heading, returnTo) => {
      if (get().status.kind !== 'open') return;
      if (!(await get().saveEditors())) return;
      await get().showView('files');
      set({ moduleView: null, revealHeading: null });
      if (isPage(baseName(path))) {
        set({ openFile: null });
        await get().openPage(path);
        // Set once the page is open, so only its editor acts on it.
        const wanted = heading?.trim() ?? '';
        if (wanted !== '' && get().page?.path === path) set({ revealHeading: wanted });
        return;
      }
      if (!(await get().closePage())) return;
      set({
        openFile: path,
        fileReturnView: returnTo ?? null,
        pageNotice: null,
        revealHeading: heading ?? null,
      });
      get().selectEntry(path);
    },

    clearRevealHeading: () => {
      set({ revealHeading: null });
    },

    goToHeading: (heading) => {
      if (get().page !== null) set({ revealHeading: heading });
    },

    closeFile: async () => {
      if (!(await get().saveEditors())) return false;
      set({ openFile: null, fileReturnView: null });
      return true;
    },

    fileMoved: (from, to) => {
      const open = get().openFile;
      if (open !== null) set({ openFile: rebasePath(open, from, to) });
    },

    readFileBytes: (path) => platform.readBytes(path, PREVIEW_LIMIT_BYTES),
    readFileText: (path) => platform.readText(path),
    fileUrl: (path) => platform.assetUrl(path),
    openInSystem:
      platform.openInSystem === null
        ? null
        : async (path) => {
            try {
              await platform.openInSystem?.(path);
            } catch (err) {
              set({ sidebarNotice: `The file could not be opened. ${describeError(err)}` });
            }
          },
    embedTable: async (target) => {
      const path = embedPath(target);
      if (path === null) return null;
      try {
        const bytes = await platform.readBytes(path, PREVIEW_LIMIT_BYTES);
        if (fileKind(path) === 'table') {
          const tsv = path.toLowerCase().endsWith('.tsv') ? '\t' : undefined;
          return parseCsv(new TextDecoder().decode(bytes), EMBED_ROWS, tsv);
        }
        return (await readSpreadsheet(bytes, EMBED_ROWS))[0] ?? null;
      } catch {
        return null;
      }
    },
    readLinkRecord: async (path) => readLinkRecord(await platform.readText(path)),
    checkLinkedFile: (record) => checkLinkedFile(platform, record),
  };
}
