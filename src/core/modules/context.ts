import type { Disposable, ModuleApp, ModuleContext, ModuleLogger } from '../api';
import type { CardKind, CardStore } from '../sync/cards';
import { openPdf } from '../files/pdf';
import { parseInk } from '../ink/inkFile';
import { inkPicture } from '../ink/picture';
import { InkSurface, type SurfaceHooks } from '../ink/surface';
import { freeName } from '../notebooks/notebookService';
import { localTimestamp } from '../pages/frontmatter';
import { FILE_SNAPSHOT_LIMIT, saveFileSnapshot } from '../pages/snapshots';
import { parseRecord, updateRecord } from '../records/records';
import {
  MATCH_END,
  MATCH_START,
  normaliseVaultPath,
  vaultPathOf,
  type DeviceKind,
  type PlatformAdapter,
} from '../platform';
import { VAULT_DIR } from '../vault/vaultConfig';
import type { Contributions, ContributionsState } from './contributions';
import { assistantActionsFor, handlerReads, runAssistantAction } from './contributions';
import type { ModuleManifest } from './manifest';
import { defaultAppearance, type Appearance } from '../settings/appearance';

/** What the app gives modules: ModuleApp, plus the open vault's full path. */
export interface AppBridge extends ModuleApp {
  /** Readable cards on the relay; null until Cloud sync is set up. */
  cloudCards?(): CardStore | null;
  appearance?(): Appearance;
  applyAppearance?(value: Appearance): Promise<void>;
  pdfHighlight?(path: string): string | null;
  pdfPage?(path: string): number | null;
  vaultRoot(): string | null;
  /** The pen tools, filters and module tools, for a writing surface a module attaches. */
  inkHooks(): Omit<SurfaceHooks, 'onChange'>;
  /** Chooses a widget's tab and opens the panel it is in. */
  showWidget?(id: string): Promise<void>;
}

export interface ContextDeps {
  platform: PlatformAdapter;
  device: DeviceKind;
  contributions: Contributions;
  /** The app, once the store has connected it. */
  app?: () => AppBridge | null;
  /** Defaults to the console; tests pass a quiet one. */
  logger?: ModuleLogger;
}

/** Lists in ContributionsState that hold registered items. */
type ListKey =
  | 'readingActions'
  | 'timerProviders'
  | 'panels'
  | 'pageTypes'
  | 'commands'
  | 'fileHandlers'
  | 'settingsPanels'
  | 'pageViews'
  | 'widgets'
  | 'calendarSources'
  | 'scheduleSources'
  | 'linkHandlers'
  | 'strokeFilters'
  | 'inkTools'
  | 'inkRecognisers'
  | 'citationProviders'
  | 'assistantTools'
  | 'assistantActions'
  | 'assistantHandlers';

export interface ModuleContextHandle {
  ctx: ModuleContext;
  /** Removes everything the module registered, newest first. Safe to call twice. */
  dispose(): void;
}

export function moduleDir(id: string): string {
  return `${VAULT_DIR}/modules/${id}`;
}

function storageFile(id: string, name: string): string {
  const normal = normaliseVaultPath(name);
  if (normal === '' || normal.includes('/')) {
    throw new Error(`Storage name must be a plain file name, not '${name}'`);
  }
  return `${moduleDir(id)}/${normal}`;
}

/** Builds the context handed to a module's activate(), and its clean-up. */
export function createModuleContext(
  manifest: ModuleManifest,
  deps: ContextDeps,
): ModuleContextHandle {
  const { id } = manifest;
  const cleanups: (() => void)[] = [];
  let disposed = false;

  function track(cleanup: () => void): Disposable {
    if (disposed) throw new Error(`Module '${id}' is switched off and cannot register anything`);
    let done = false;
    const run = () => {
      if (done) return;
      done = true;
      cleanup();
    };
    cleanups.push(run);
    return { dispose: run };
  }

  const base = deps.logger ?? console;
  const prefix = `[${id}]`;
  const log: ModuleLogger = {
    info: (...args) => {
      base.info(prefix, ...args);
    },
    warn: (...args) => {
      base.warn(prefix, ...args);
    },
    error: (...args) => {
      base.error(prefix, ...args);
    },
  };

  /** Adds an item to a contributions list until the module is switched off. */
  function contribute<K extends ListKey>(
    key: K,
    item: ContributionsState[K][number],
    clash: (other: ContributionsState[K][number]) => boolean,
    what: string,
  ): Disposable {
    const store = deps.contributions;
    const list = store.getState()[key] as readonly ContributionsState[K][number][];
    if (list.some(clash)) throw new Error(`${what} is already registered`);
    const handle = track(() => {
      store.setState((s) => ({
        [key]: (s[key] as readonly unknown[]).filter((p) => p !== item),
      }));
    });
    store.setState((s) => ({ [key]: [...(s[key] as readonly unknown[]), item] }));
    return handle;
  }

  function checkId(kind: string, itemId: string): void {
    if (!itemId.startsWith(`${id}.`)) {
      throw new Error(`${kind} id '${itemId}' must start with '${id}.'`);
    }
  }

  function deviceKey(name: string): string {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/.test(name))
      throw new Error('Use a plain storage name');
    return `${id}.${name}`;
  }
  /** The relay's readable cards, or null when there is no app or no Cloud sync. */
  function cardStore(): CardStore | null {
    const bridge = deps.app?.() ?? null;
    return bridge?.cloudCards?.() ?? null;
  }

  function app(): AppBridge {
    const bridge = deps.app?.() ?? null;
    if (bridge === null) throw new Error('The app is not ready yet');
    return bridge;
  }

  const ctx: ModuleContext = {
    appearance: {
      current: () => app().appearance?.() ?? defaultAppearance(),
      apply: (value) => {
        const bridge = app();
        if (!bridge.applyAppearance)
          return Promise.reject(new Error('Appearance settings are unavailable'));
        return bridge.applyAppearance(value);
      },
    },
    labelBluetooth: deps.platform.labelBluetooth ?? null,
    audience: deps.device === 'desktop' ? (deps.platform.audience ?? null) : null,
    fileTransfers: deps.device === 'desktop' ? (deps.platform.fileTransfers ?? null) : null,
    reading: {
      register(spec) {
        checkId('Reading action', spec.id);
        return contribute(
          'readingActions',
          { ...spec, moduleId: id },
          (p) => p.id === spec.id,
          `Reading action '${spec.id}'`,
        );
      },
      actions: () => deps.contributions.getState().readingActions,
      subscribe: (listener) =>
        track(
          deps.contributions.subscribe((next, prev) => {
            if (next.readingActions !== prev.readingActions) listener();
          }),
        ),
      highlight: (path) => app().pdfHighlight?.(path) ?? null,
      page: (path) => app().pdfPage?.(path) ?? null,
    },
    timers: {
      register(spec) {
        checkId('Timer provider', spec.id);
        return contribute(
          'timerProviders',
          { ...spec, moduleId: id },
          (p) => p.id === spec.id,
          `A timer provider with id '${spec.id}'`,
        );
      },
      start(name, milliseconds) {
        if (!Number.isFinite(milliseconds) || milliseconds <= 0) return false;
        const provider = deps.contributions.getState().timerProviders[0];
        if (!provider) return false;
        provider.start(name, milliseconds);
        return true;
      },
    },
    manifest,
    platform: deps.device,
    log,
    views: {
      hasPageView: (viewId) => deps.contributions.getState().pageViews.some((v) => v.id === viewId),
      registerSidebarPanel(spec) {
        checkId('Panel', spec.id);
        return contribute(
          'panels',
          { ...spec, moduleId: id },
          (p) => p.id === spec.id,
          `A panel with id '${spec.id}'`,
        );
      },
      registerSettingsPanel(spec) {
        checkId('Settings panel', spec.id);
        return contribute(
          'settingsPanels',
          { ...spec, moduleId: id },
          (p) => p.moduleId === id,
          `A settings panel for '${id}'`,
        );
      },
      registerPageView(spec) {
        checkId('View', spec.id);
        return contribute(
          'pageViews',
          { ...spec, moduleId: id },
          (v) => v.id === spec.id,
          `A view with id '${spec.id}'`,
        );
      },
      registerWidget(spec) {
        checkId('Widget', spec.id);
        return contribute(
          'widgets',
          { ...spec, moduleId: id },
          (w) => w.id === spec.id,
          `A widget with id '${spec.id}'`,
        );
      },
      async showWidget(widgetId) {
        checkId('Widget', widgetId);
        const known = deps.contributions.getState().widgets.some((w) => w.id === widgetId);
        if (!known) throw new Error(`No widget '${widgetId}' is registered`);
        const bridge = app();
        if (!bridge.showWidget) throw new Error('Widgets cannot be shown here');
        await bridge.showWidget(widgetId);
      },
      registerCalendarSource(spec) {
        checkId('Calendar source', spec.id);
        return contribute(
          'calendarSources',
          { ...spec, moduleId: id },
          (s) => s.id === spec.id,
          `A calendar source with id '${spec.id}'`,
        );
      },
      registerScheduleSource(spec) {
        checkId('Schedule source', spec.id);
        return contribute(
          'scheduleSources',
          { ...spec, moduleId: id },
          (s) => s.id === spec.id,
          `A schedule source with id '${spec.id}'`,
        );
      },
      registerLinkHandler(spec) {
        checkId('Link handler', spec.id);
        if (!/^[a-z]{1,12}$/.test(spec.kind))
          throw new Error(`Link kind '${spec.kind}' must be 1 to 12 lower-case letters`);
        return contribute(
          'linkHandlers',
          { ...spec, moduleId: id },
          (h) => h.kind === spec.kind,
          `A handler for '${spec.kind}' links`,
        );
      },
    },
    programs: deps.platform.programs,
    deviceStorage: {
      read: async <T>(name: string): Promise<T | null> => {
        const value = await deps.platform.secureRead(deviceKey(name));
        return value === null ? null : (JSON.parse(value) as T);
      },
      write: async (name, data) => {
        await deps.platform.secureWrite(deviceKey(name), JSON.stringify(data));
      },
      remove: async (name) => {
        await deps.platform.secureWrite(deviceKey(name), null);
      },
    },
    cards: {
      // Sending to the phone is a nicety: before the app is ready, or without
      // Cloud sync, there is simply nowhere to send, and saving carries on.
      available: () => cardStore() !== null,
      put: async (kind, id, value) => {
        await cardStore()?.put(kind, id, value);
      },
      get: async <T>(kind: CardKind, id: string) => (await cardStore()?.get<T>(kind, id)) ?? null,
      list: async (kind, since) => (await cardStore()?.list(kind, since)) ?? [],
      remove: async (kind, id) => {
        await cardStore()?.remove(kind, id);
      },
    },
    search: {
      query: async (query, limit = 20) => {
        if (query.trim() === '') return [];
        const hits = await deps.platform.index.search(query, Math.max(1, Math.min(limit, 100)));
        return hits.map((hit) => ({
          path: hit.path,
          title: hit.title,
          snippet: hit.snippet.split(MATCH_START).join('').split(MATCH_END).join(''),
        }));
      },
    },
    assistant: {
      register(spec) {
        checkId('Assistant tool', spec.id);
        if (!/^[A-Za-z0-9_.-]{1,64}$/.test(spec.id)) {
          throw new Error(
            `Assistant tool id '${spec.id}' may only use letters, digits, '.', '_' and '-'`,
          );
        }
        return contribute(
          'assistantTools',
          { ...spec, moduleId: id },
          (t) => t.id === spec.id,
          `Assistant tool '${spec.id}'`,
        );
      },
      tools: () => deps.contributions.getState().assistantTools,
      action(spec) {
        checkId('Assistant action', spec.id);
        return contribute(
          'assistantActions',
          { ...spec, moduleId: id },
          (a) => a.id === spec.id,
          `Assistant action '${spec.id}'`,
        );
      },
      actions: (where, target) => assistantActionsFor(deps.contributions.getState(), where, target),
      run: (actionId, target, options) =>
        runAssistantAction(deps.contributions.getState(), actionId, target, options?.edit === true),
      handle(spec) {
        checkId('Assistant handler', spec.id);
        return contribute(
          'assistantHandlers',
          { ...spec, moduleId: id },
          () => deps.contributions.getState().assistantHandlers.length > 0,
          'An assistant handler',
        );
      },
      name: () => deps.contributions.getState().assistantHandlers[0]?.name ?? null,
      readable: (path) => {
        const handler = deps.contributions.getState().assistantHandlers[0];
        return handler ? handlerReads(handler, path) : true;
      },
      subscribe(listener) {
        const stop = deps.contributions.subscribe((now, before) => {
          if (
            now.assistantActions !== before.assistantActions ||
            now.assistantHandlers !== before.assistantHandlers
          )
            listener();
        });
        return track(stop);
      },
    },
    web: {
      fetch: async (input, init) => {
        const raw = input instanceof Request ? input.url : String(input);
        const url = new URL(raw);
        if (
          url.protocol !== 'https:' ||
          url.username ||
          url.password ||
          url.port ||
          !manifest.network.includes(url.hostname)
        ) {
          throw new Error(
            `The module may only reach the sites in its manifest, not ${url.hostname}`,
          );
        }
        return globalThis.fetch(input, init);
      },
      request: async (request) => {
        const url = new URL(request.url);
        if (
          url.protocol !== 'https:' ||
          url.username ||
          url.password ||
          url.port ||
          !manifest.network.includes(url.hostname)
        )
          throw new Error('This network address is not allowed by the module');
        return deps.platform.microsoftRequest(request);
      },
      getText: async (url) => {
        let host: string;
        try {
          const parsed = new URL(url);
          if (parsed.protocol !== 'https:') throw new Error();
          host = parsed.hostname;
        } catch {
          throw new Error(`'${url}' is not an https web address`);
        }
        if (!manifest.network.includes(host)) {
          throw new Error(`The module may only read from the sites in its manifest, not ${host}`);
        }
        return deps.platform.fetchText(url);
      },
      open: async (url) => {
        if (!/^https?:\/\//i.test(url)) throw new Error(`'${url}' is not a web address`);
        await deps.platform.openWebLink(url);
      },
    },
    ink: {
      handwriting: deps.platform.handwriting,
      async read(path) {
        try {
          const { ink, error } = parseInk(await deps.platform.readText(path));
          return error === null
            ? { strokes: ink.strokes, recognisedText: ink.recognisedText }
            : null;
        } catch {
          return null;
        }
      },
      picture: (strokes) => inkPicture(strokes),
      registerRecogniser(spec) {
        checkId('Recogniser', spec.id);
        return contribute(
          'inkRecognisers',
          { ...spec, moduleId: id },
          (r) => r.id === spec.id,
          `A recogniser with id '${spec.id}'`,
        );
      },
      attach(element, options) {
        const surface = new InkSurface(element, options.strokes, {
          ...app().inkHooks(),
          onChange: options.onChange,
        });
        surface.setEditable(options.editable ?? true);
        const handle = track(() => {
          surface.destroy();
        });
        return {
          setStrokes: (strokes) => {
            surface.setStrokes(strokes);
          },
          setEditable: (editable) => {
            surface.setEditable(editable);
          },
          dispose: () => {
            handle.dispose();
          },
        };
      },
      registerStrokeFilter(spec) {
        checkId('Stroke filter', spec.id);
        return contribute(
          'strokeFilters',
          { ...spec, moduleId: id },
          (f) => f.id === spec.id,
          `A stroke filter with id '${spec.id}'`,
        );
      },
      registerTool(spec) {
        checkId('Ink tool', spec.id);
        return contribute(
          'inkTools',
          { ...spec, moduleId: id },
          (t) => t.id === spec.id,
          `An ink tool with id '${spec.id}'`,
        );
      },
    },
    citations: {
      register(spec) {
        checkId('Citation provider', spec.id);
        return contribute(
          'citationProviders',
          { ...spec, moduleId: id },
          () => true,
          'A citation provider',
        );
      },
      refresh() {
        deps.contributions.setState((s) => ({ citationVersion: s.citationVersion + 1 }));
      },
      bibliography() {
        return deps.contributions.getState().citationProviders[0]?.bibliography?.() ?? null;
      },
    },
    pandoc: {
      version: () => deps.platform.pandocVersion(),
      toWord: (options) => deps.platform.pandocToWord(options),
    },
    pageTypes: {
      register(spec) {
        if (!/^[a-z][a-z0-9-]*$/.test(spec.type)) {
          throw new Error(`Page type '${spec.type}' must be lower case letters, digits and -`);
        }
        if (spec.type === 'page') throw new Error("'page' is the core page type");
        return contribute(
          'pageTypes',
          { ...spec, moduleId: id },
          (t) => t.type === spec.type,
          `A page type '${spec.type}'`,
        );
      },
    },
    commands: {
      register(spec) {
        checkId('Command', spec.id);
        return contribute(
          'commands',
          { ...spec, moduleId: id },
          (c) => c.id === spec.id,
          `A command with id '${spec.id}'`,
        );
      },
    },
    files: {
      get browseForPaper() {
        const browse = deps.platform.browseForPaper;
        if (!browse) return null;
        return async (url: string) => {
          const address = new URL(url);
          if (
            id !== 'references' ||
            address.protocol !== 'https:' ||
            address.username ||
            address.password
          )
            throw new Error('Enter an HTTPS link to the paper.');
          return browse(address.href);
        };
      },
      downloadPaper: async (url, zoteroKey) => {
        const address = new URL(url);
        if (
          id !== 'references' ||
          address.protocol !== 'https:' ||
          address.username ||
          address.password
        )
          throw new Error('Enter a direct HTTPS link to a PDF.');
        if (zoteroKey && address.origin !== 'https://api.zotero.org')
          throw new Error('Invalid Zotero file address.');
        return deps.platform.downloadPaper(address.href, zoteroKey);
      },
      importFile: (source, folder) => {
        if (!deps.platform.materials)
          return Promise.reject(new Error('Import files from the desktop app.'));
        return deps.platform.materials.importFile(source, folder);
      },
      importPowerPoint: (source, folder) => {
        if (!deps.platform.materials)
          return Promise.reject(new Error('Import PowerPoint files from the desktop app.'));
        return deps.platform.materials.importPowerPoint(source, folder);
      },
      openPdf: (bytes) => openPdf(bytes),
      register(spec) {
        checkId('File handler', spec.id);
        const extensions = spec.extensions.map((e) => e.toLowerCase());
        if (extensions.some((e) => !/^\.[a-z0-9.-]+$/.test(e) || e.endsWith('.md'))) {
          throw new Error(`File handler '${spec.id}' has an ending it cannot use`);
        }
        return contribute(
          'fileHandlers',
          { ...spec, extensions, moduleId: id },
          (h) =>
            h.id === spec.id ||
            (!!h.fallback === !!spec.fallback && h.extensions.some((e) => extensions.includes(e))),
          `A file handler for ${extensions.join(', ')}`,
        );
      },
    },
    vault: {
      listDir: (path) => deps.platform.listDir(path),
      exists: (path) => deps.platform.exists(path),
      readText: (path) => deps.platform.readText(path),
      writeText: (path, text) => deps.platform.writeTextAtomic(path, text),
      readBytes: (path) => deps.platform.readBytes(path, FILE_SNAPSHOT_LIMIT),
      writeBytes: (path, data) => deps.platform.writeBytes(path, data),
      keepSnapshot: async (path) => {
        await saveFileSnapshot(deps.platform, path);
      },
      createNew: (path, text) => deps.platform.createNew(path, text),
      ensureDir: (path) => deps.platform.ensureDir(path),
      freeName: (folder, base, ext) => freeName(deps.platform, folder, base, ext),
      readRecord: async (path) => parseRecord(await deps.platform.readText(path)),
      updateRecord: async (path, changes) => {
        const text = await deps.platform.readText(path);
        await deps.platform.writeTextAtomic(path, updateRecord(text, changes));
      },
      createRecord: async (folder, name, kind, data) => {
        if (!/^[a-z][a-z0-9-]*$/.test(kind)) throw new Error(`'${kind}' cannot be a record kind`);
        const file = await freeName(deps.platform, folder, name, `.${kind}.yaml`);
        const path = folder === '' ? file : `${folder}/${file}`;
        const text = updateRecord('', {
          id: crypto.randomUUID(),
          created: localTimestamp(),
          ...data,
        });
        await deps.platform.createNew(path, text);
        return path;
      },
      fileInfo: (path, external) => deps.platform.fileInfo(path, external),
      hashFile: (path, external) => deps.platform.hashFile(path, external),
      pickFiles: (options) => deps.platform.pickFiles(options),
      vaultPathOf: (fullPath) => {
        const root = app().vaultRoot();
        return root === null ? null : vaultPathOf(root, fullPath);
      },
      fileUrl: (path) => deps.platform.assetUrl(path),
      watch(listener) {
        const stop = deps.platform.watch(listener);
        return track(stop);
      },
    },
    app: {
      beforeLeave(save) {
        const stop = app().beforeLeave(save);
        return track(() => {
          stop.dispose();
        });
      },
      graph: () => app().graph(),
      open: (path, options) => app().open(path, options),
      createFolder: (folder, title) => app().createFolder(folder, title),
      createPage: (folder, title, type, content, options) =>
        app().createPage(folder, title, type, content, options),
      openPage: () => app().openPage(),
      insertText: (text, citation) => app().insertText(text, citation),
      todayPage: () => app().todayPage(),
      dayPage: (day) => app().dayPage(day),
      scheduled: () => app().scheduled(),
      reschedule: (key, start, end) => app().reschedule(key, start, end),
      watchScheduled(listener) {
        const stop = app().watchScheduled(listener);
        return track(() => {
          stop.dispose();
        });
      },
      appendToPage: (path, markdown, options) => app().appendToPage(path, markdown, options),
      changePage: (path, change) => app().changePage(path, change),
      openView: (viewId, param) => app().openView(viewId, param),
      pageProperties: (path) => app().pageProperties(path),
      setPageProperties: (path, changes) => app().setPageProperties(path, changes),
      askText: (options) => app().askText(options),
      choose: (options) => app().choose(options),
      askToRecycle: (options) => app().askToRecycle(options),
      renameItem: (path, title) => app().renameItem(path, title),
      moveItem: (path, folder) => app().moveItem(path, folder),
      notify: (message) => {
        app().notify(message);
      },
      timerAlert: () => {
        app().timerAlert();
      },
      items: () => app().items(),
      linksTo: (path) => app().linksTo(path),
      linkTarget: (path) => app().linkTarget(path),
      resolveLink: (target, from) => app().resolveLink(target, from),
    },
    storage: {
      async read<T>(name: string): Promise<T | null> {
        const path = storageFile(id, name);
        if (!(await deps.platform.exists(path))) return null;
        return JSON.parse(await deps.platform.readText(path)) as T;
      },
      async write(name, data) {
        const path = storageFile(id, name);
        await deps.platform.ensureDir(moduleDir(id));
        await deps.platform.writeTextAtomic(path, `${JSON.stringify(data, null, 2)}\n`);
      },
    },
    onDispose(fn) {
      track(fn);
    },
  };

  return {
    ctx,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const cleanup of cleanups.reverse()) {
        try {
          cleanup();
        } catch (err) {
          log.error('Error while switching off:', err);
        }
      }
      cleanups.length = 0;
    },
  };
}
