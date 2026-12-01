import type { VaultItem } from '../api';
import { playTimerSound } from '../audio/timerSound';
import { linkTargetFor, resolveLink, suffixKeys } from '../links/resolve';
import { dateOf, dayOf } from '../pages/daily';
import { addUnderHeading } from '../pages/sections';
import type { AppBridge } from '../modules/context';
import { pageProperties, parsePage, serialisePage, updateProperties } from '../pages/frontmatter';
import type { PageRef, PlatformAdapter } from '../platform';
import type { AppStore } from './appStore';
import { parseAppearance } from '../settings/appearance';
import { DOCK_PLACES, dockContents } from '../settings/layout';

function item(ref: PageRef): VaultItem {
  return { path: ref.path, title: ref.title, type: ref.type, changed: ref.mtime ?? null };
}

/** What modules reach the app through: ModuleApp in src/core/api, backed by the store. */
export function createModuleBridge(store: AppStore, platform: PlatformAdapter): AppBridge {
  const state = () => store.getState();

  /** Changes a page's text, saving it first if it is open, so nothing typed is lost. */
  async function changePage(path: string, change: (text: string) => string): Promise<void> {
    if (state().page?.path === path) {
      await state().savePageNow();
      if (state().saveState !== 'saved' || state().pageConflict)
        throw new Error('Save the current page before adding to it.');
    }
    const text = await platform.readText(path);
    const next = change(text);
    if (next !== text) await platform.writeTextAtomic(path, next);
  }

  /** The index's pages once it has caught up with recent changes. */
  async function pages(): Promise<PageRef[]> {
    if (state().status.kind !== 'open') return [];
    await state().indexIdle();
    return platform.index.pages();
  }

  return {
    beforeLeave: (save) => state().registerEditorSave(save),
    appearance: () => state().settings.appearance,
    applyAppearance: async (value) => {
      await state().setAppearance(parseAppearance(value));
      if (state().settingsError)
        throw new Error(state().settingsError ?? 'Appearance could not be saved');
    },
    pdfHighlight: (path) =>
      state().openFile === path
        ? (/^page=\d+&highlight=([\w-]+)$/.exec(state().revealHeading ?? '')?.[1] ?? null)
        : null,
    pdfPage: (path) => {
      const s = state();
      const match =
        s.openFile === path
          ? /^page=(\d+)(?:&highlight=[\w-]+)?$/.exec(s.revealHeading ?? '')
          : null;
      return match ? Math.max(1, Number(match[1])) : null;
    },
    graph: () => state().vaultGraph(),
    inkHooks: () => ({
      settings: () => state().pen,
      onPen: () => {
        state().notePen();
      },
      dark: () => document.documentElement.style.colorScheme === 'dark',
      filters: () => state().strokeFilters,
      tool: (id) => state().inkTools.find((t) => t.id === id) ?? null,
    }),
    cloudCards: () => state().cloudCards(),
    vaultRoot: () => {
      const status = state().status;
      return status.kind === 'open' ? status.vault.root : null;
    },
    open: (path, options) => state().openPath(path, options?.heading, options?.returnTo),
    createFolder: (folder, title) =>
      folder === '' ? state().createNotebook(title) : state().createSection(folder, title),
    createPage: (folder, title, type, content, options) =>
      type === undefined
        ? state().createPage(folder, title, content, options?.background)
        : state().createTypedPage(folder, type, title, content, options?.background),
    openPage: () => state().page?.path ?? null,
    todayPage: () => state().ensureDay(dayOf(new Date())),
    dayPage: (day) => {
      const date = dateOf(day);
      if (date === null) return Promise.reject(new Error(`'${day}' is not a date`));
      return state().ensureDay(dayOf(date));
    },
    scheduled: async () => {
      const lists = await Promise.all(
        state().scheduleSources.map((s) => s.items().catch(() => [])),
      );
      return lists.flat();
    },
    watchScheduled: (listener) => {
      // Each source's own subscription, renewed whenever the sources change.
      let stops: (() => void)[] = [];
      const follow = () => {
        for (const stop of stops) stop();
        stops = state().scheduleSources.flatMap((s) =>
          s.subscribe ? [s.subscribe(listener)] : [],
        );
      };
      follow();
      const stopStore = store.subscribe((now, before) => {
        if (now.scheduleSources === before.scheduleSources) return;
        follow();
        listener();
      });
      return {
        dispose: () => {
          stopStore();
          for (const stop of stops) stop();
          stops = [];
        },
      };
    },
    reschedule: async (key, start, end) => {
      const source = state().scheduleSources.find((s) => key.startsWith(`${s.id}:`));
      if (!source) throw new Error('Nothing can move that item: its module may be switched off.');
      await source.move(key, start, end);
    },
    appendToPage: async (path, markdown, options) => {
      await changePage(path, (text) => {
        if (options?.under !== undefined) return addUnderHeading(text, options.under, markdown);
        const line = markdown.endsWith('\n') ? markdown : `${markdown}\n`;
        const gap = text === '' || text.endsWith('\n') ? '' : '\n';
        return `${text}${gap}${line}`;
      });
    },
    changePage: (path, change) => changePage(path, change),
    insertText: (text, citation) => {
      const editor = state().pageEditor?.editor;
      if (!editor || editor.isDestroyed || !editor.isEditable) return false;
      return editor
        .chain()
        .focus()
        .insertContent([
          ...(text ? [{ type: 'text', text }] : []),
          ...(citation ? [{ type: 'citation', attrs: { inner: citation } }] : []),
        ])
        .run();
    },
    openView: (id, param) => state().openModuleView(id, param ?? null),
    showWidget: async (id) => {
      const s = state();
      const shown = dockContents(s.homeLayout().docks, s.widgets);
      const place = DOCK_PLACES.find((p) => shown[p].includes(id)) ?? 'rightTop';
      if (shown[place].includes(id)) s.focusDockWidget(place, id);
      else await s.placeWidget(s.widgets, id, place);
      if (place === 'left') {
        if (state().compact) state().setDrawer('sidebar');
        return;
      }
      if (!state().settings.appearance.sidePanel) await state().setAppearance({ sidePanel: true });
      if (state().compact) state().setDrawer('panel');
    },
    pageProperties: async (path) => {
      const page = parsePage(await platform.readText(path));
      return page.error === null ? pageProperties(page) : null;
    },
    setPageProperties: async (path, changes) => {
      // The open page changes through the editor's session, so nothing is lost.
      if (state().page?.path === path) {
        if (state().pageConflict)
          throw new Error('Resolve the page conflict before changing properties.');
        state().setPageProperties(changes);
        await state().savePageNow();
        if (state().saveState !== 'saved')
          throw new Error('The page properties could not be saved.');
        return;
      }
      const page = parsePage(await platform.readText(path));
      await platform.writeTextAtomic(path, serialisePage(updateProperties(page, changes)));
    },
    askText: (options) => state().askText(options),
    choose: (options) => state().askChoice(options),
    askToRecycle: (options) => state().askToRecycle(options),
    renameItem: (path, title) => state().renameItem(path, title),
    moveItem: (path, folder) => state().moveItem(path, folder),
    notify: (message) => {
      store.setState({ sidebarNotice: message });
    },
    timerAlert: () => {
      void playTimerSound(state().settings.appearance);
    },
    items: async () => (await pages()).map(item),
    linksTo: async (path) => {
      const all = await pages();
      const refs = await platform.index.backlinks(suffixKeys(path));
      const sources = new Set(
        refs
          .filter((r) => r.source !== path && resolveLink(r.target, r.source, all)?.path === path)
          .map((r) => r.source),
      );
      return all.filter((p) => sources.has(p.path)).map(item);
    },
    linkTarget: async (path) => linkTargetFor(path, await pages()),
    resolveLink: async (target, from) => resolveLink(target, from, await pages())?.path ?? null,
  };
}
