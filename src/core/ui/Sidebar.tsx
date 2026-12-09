import {
  ArrowDownUp,
  ArrowLeftRight,
  CalendarDays,
  Columns2,
  Compass,
  House,
  PanelLeftClose,
  Plus,
  RotateCw,
  Settings,
  SlidersHorizontal,
  Star,
  FileText,
  Folder,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type { OpenVault } from '../vault/vaultService';
import { useApp } from './AppStoreContext';
import { updatedText } from './updated';
import { FOLDER_SORT_NAMES, FOLDER_SORTS } from '../notebooks/sectionMeta';
import { dockContents } from '../settings/layout';
import { Dock, DockSplitter } from './Dock';
import { Logo } from './Logo';
import { Menu } from './Menu';
import { ModulePanels } from './ModulePanels';
import { NotebookTree } from './NotebookTree';
import { SidebarTools } from './SidebarTools';
import { NotebookResize } from './NotebookResize';
import './sidebar.css';
import { SearchBox, SearchResults } from './SearchPanel';
import { useFavourites, useHomeLayout, useWidgets } from './widgets';

/** Name shown for a vault: the last part of its folder path. */
export function vaultName(root: string): string {
  const parts = root.split(/[\\/]/).filter((p) => p !== '');
  return parts.at(-1) ?? root;
}

/** Up to two letters for a name, for its badge. */
export function initials(name: string): string {
  const words = name.split(/[\s_-]+/).filter((w) => w !== '');
  const letters =
    words.length > 1 ? (words[0]?.[0] ?? '') + (words[1]?.[0] ?? '') : name.slice(0, 2);
  return letters.toUpperCase();
}

const ICON = { size: 17, strokeWidth: 1.75, 'aria-hidden': true } as const;

export function Sidebar({
  vault,
  onCollapse,
  onOpenCommands,
}: {
  vault: OpenVault;
  onCollapse: () => void;
  onOpenCommands?: () => void;
}) {
  const refreshTree = useApp((s) => s.refreshTree);
  const rootFolder = useApp((s) => s.tree.folders['']);
  const setFolderSort = useApp((s) => s.setFolderSort);
  const rootSort = (rootFolder?.status === 'loaded' ? rootFolder.meta?.sort : null) ?? 'manual';
  const [sortMenu, setSortMenu] = useState<{ x: number; y: number } | null>(null);
  const closeVault = useApp((s) => s.closeVault);
  const view = useApp((s) => s.view);
  const showView = useApp((s) => s.showView);
  const conflicts = useApp((s) => s.conflicts.length);
  const createNotebook = useApp((s) => s.createNotebook);
  const setRenaming = useApp((s) => s.setRenaming);
  const notice = useApp((s) => s.sidebarNotice);
  const dismissNotice = useApp((s) => s.dismissSidebarNotice);
  const results = useApp((s) => s.searchResults);
  const openToday = useApp((s) => s.openToday);
  const newCommands = useApp((s) => s.commands).filter((c) => c.places?.includes('new'));
  const runCommand = useApp((s) => s.runCommand);
  const atHome = useApp((s) => s.atHome());
  const goHome = useApp((s) => s.goHome);
  const [newMenu, setNewMenu] = useState<{ x: number; y: number } | null>(null);
  const [lookMenu, setLookMenu] = useState<{ x: number; y: number } | null>(null);
  const look = useApp((s) => s.settings.appearance);
  const setAppearance = useApp((s) => s.setAppearance);
  const name = vaultName(vault.root);

  const newNotebook = () => {
    void createNotebook().then((path) => {
      if (path !== null) setRenaming(path);
    });
  };

  return (
    <nav className="sidebar" aria-label="Vault">
      <header className="sidebar-header" data-window-drag>
        <Logo className="brand-mark" size={40} />
        <div className="brand-text">
          <span className="brand-name">BenchWork</span>
          <h1 className="vault-name" title={vault.root}>
            {name}
          </h1>
        </div>
        <button
          type="button"
          className="icon-button"
          title="Hide the sidebar"
          aria-label="Hide the sidebar"
          onClick={onCollapse}
        >
          <PanelLeftClose {...ICON} />
        </button>
      </header>

      {notice !== null && (
        <div className="notice sidebar-notice" role="alert">
          <span>{notice}</span>
          <button type="button" className="quiet" aria-label="Dismiss" onClick={dismissNotice}>
            ×
          </button>
        </div>
      )}

      <SearchBox />

      <ul className="sidebar-nav">
        <li>
          <button
            type="button"
            className="nav-item"
            aria-pressed={atHome}
            onClick={() => void goHome()}
          >
            <House {...ICON} />
            Home
          </button>
        </li>
        <li>
          <button
            type="button"
            className="nav-item"
            title="Today's page (Ctrl+Shift+D)"
            onClick={() => void openToday()}
          >
            <CalendarDays {...ICON} />
            Today
          </button>
        </li>
        {onOpenCommands && (
          <li>
            <button
              type="button"
              className="nav-item"
              title="Quick jump to pages, tools or commands (Ctrl+K)"
              onClick={onOpenCommands}
            >
              <Compass {...ICON} />
              Jump…
            </button>
          </li>
        )}
        <SidebarTools />
        {conflicts > 0 && (
          <li>
            <button
              type="button"
              className="nav-item differences"
              title="Pages changed on two devices before they synced"
              aria-pressed={view === 'conflicts'}
              onClick={() => {
                void showView('conflicts');
              }}
            >
              <Columns2 {...ICON} />
              Differences
              <span className="nav-count">{conflicts}</span>
            </button>
          </li>
        )}
      </ul>

      {results === null && <Favourites />}

      <div className="sidebar-section-head">
        <span>{results === null ? 'Notebooks' : 'Search results'}</span>
        <button
          type="button"
          className="icon-button"
          title="List options"
          aria-label="List options"
          aria-haspopup="menu"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            setLookMenu({ x: rect.left, y: rect.bottom });
          }}
        >
          <SlidersHorizontal size={14} strokeWidth={1.75} aria-hidden />
        </button>
        {results === null && (
          <button
            type="button"
            className="icon-button"
            title="Sort notebooks and sections (a folder can have its own: right-click it, then Sort)"
            aria-label="Sort notebooks and sections"
            aria-haspopup="menu"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setSortMenu({ x: rect.left, y: rect.bottom });
            }}
          >
            <ArrowDownUp size={14} strokeWidth={1.75} aria-hidden />
          </button>
        )}
        <button
          type="button"
          className="icon-button"
          title="Refresh"
          aria-label="Refresh"
          onClick={() => void refreshTree()}
        >
          <RotateCw size={14} strokeWidth={1.75} aria-hidden />
        </button>
        <button
          type="button"
          className="icon-button"
          title={newCommands.length === 0 ? 'New notebook' : 'New'}
          aria-label={newCommands.length === 0 ? 'New notebook' : 'New'}
          aria-haspopup={newCommands.length === 0 ? undefined : 'menu'}
          onClick={(e) => {
            // With modules adding things to make, + offers a choice.
            if (newCommands.length === 0) {
              newNotebook();
              return;
            }
            const rect = e.currentTarget.getBoundingClientRect();
            setNewMenu({ x: rect.left, y: rect.bottom });
          }}
        >
          <Plus size={15} strokeWidth={1.75} aria-hidden />
        </button>
      </div>
      {sortMenu !== null && (
        <Menu
          label="Sort notebooks and sections"
          x={sortMenu.x}
          y={sortMenu.y}
          items={[
            ...FOLDER_SORTS.map((by) => ({
              label: FOLDER_SORT_NAMES[by],
              checked: rootSort === by,
              onSelect: () => void setFolderSort('', by),
            })),
          ]}
          onClose={() => {
            setSortMenu(null);
          }}
        />
      )}
      {lookMenu !== null && (
        <Menu
          label="List options"
          x={lookMenu.x}
          y={lookMenu.y}
          items={[
            ...(['compact', 'comfortable', 'roomy'] as const).map((d) => ({
              label: `${d.charAt(0).toUpperCase()}${d.slice(1)} rows`,
              checked: look.treeDensity === d,
              onSelect: () => void setAppearance({ treeDensity: d }),
            })),
            {
              label: 'Lines showing what is inside what',
              checked: look.treeLines,
              onSelect: () => void setAppearance({ treeLines: !look.treeLines }),
            },
            {
              label: 'Hide the Daily notebook',
              checked: look.hideDaily,
              onSelect: () => void setAppearance({ hideDaily: !look.hideDaily }),
            },
            {
              label: 'Pages only, no other files',
              checked: look.pagesOnly,
              onSelect: () => void setAppearance({ pagesOnly: !look.pagesOnly }),
            },
          ]}
          onClose={() => {
            setLookMenu(null);
          }}
        />
      )}
      {newMenu !== null && (
        <Menu
          label="New"
          x={newMenu.x}
          y={newMenu.y}
          items={[
            { label: 'New notebook', onSelect: newNotebook },
            ...newCommands.map((c) => ({
              label: c.title,
              onSelect: () => void runCommand(c.id, { folder: null }),
            })),
          ]}
          onClose={() => {
            setNewMenu(null);
          }}
        />
      )}

      <div className="sidebar-body notebook-pane" style={{ flexBasis: look.notebookHeight }}>
        {results === null ? <NotebookTree /> : <SearchResults results={results} />}
      </div>
      <NotebookResize />
      <ModulePanels />
      <LeftDock />

      <footer className="sidebar-footer">
        <span className="vault-badge" aria-hidden="true">
          {initials(name)}
        </span>
        <div className="vault-card">
          <span className="vault-card-name">{name}</span>
          <SyncStatusPill />
        </div>
        <button
          type="button"
          className="icon-button"
          title="Settings"
          aria-label="Settings"
          aria-pressed={view === 'settings'}
          onClick={() => {
            void showView(view === 'settings' ? 'files' : 'settings');
          }}
        >
          <Settings {...ICON} />
        </button>
        <button
          type="button"
          className="icon-button"
          title="Switch vault"
          aria-label="Switch vault"
          onClick={() => void closeVault()}
        >
          <ArrowLeftRight {...ICON} />
        </button>
      </footer>
    </nav>
  );
}

/** Widgets under the notebooks, such as a calendar; just an add button while empty. */
function LeftDock() {
  const widgets = useWidgets();
  const { docks } = useHomeLayout();
  const setDockSize = useApp((s) => s.setDockSize);
  const ids = dockContents(docks, widgets).left;
  const box = useRef<HTMLDivElement>(null);
  if (ids.length === 0) {
    return <Dock place="left" ids={ids} widgets={widgets} className="dock-left" />;
  }
  return (
    <>
      <DockSplitter
        label="Size of the widgets under the notebooks"
        onMove={(dy) => {
          box.current?.style.setProperty('height', `${String(docks.leftSize - dy)}px`);
        }}
        onDone={(dy) => void setDockSize({ leftSize: docks.leftSize - dy })}
      />
      <div ref={box} className="dock-left-box" style={{ height: `${String(docks.leftSize)}px` }}>
        <Dock place="left" ids={ids} widgets={widgets} className="dock-left" />
      </div>
    </>
  );
}

/** Live sync status in the sidebar footer; click to sync now or open Sync settings. */
function SyncStatusPill() {
  const relay = useApp((s) => s.relaySync);
  const desktop = useApp((s) => s.desktopSync);
  const syncCloudNow = useApp((s) => s.syncCloudNow);
  const openSettings = useApp((s) => s.openSettings);

  let label = 'Local vault';
  let tone: 'idle' | 'busy' | 'ok' | 'error' = 'idle';
  let title = 'Open Sync settings';
  let onClick = () => {
    void openSettings('sync');
  };

  if (relay.enabled) {
    if (relay.busy) {
      label = 'Syncing…';
      tone = 'busy';
      title = relay.progress || 'Cloud sync is running';
    } else if (relay.error) {
      label = 'Sync issue';
      tone = 'error';
      title = relay.error;
    } else {
      const when = relay.lastSync ? updatedText(relay.lastSync) : '';
      label = when ? `Synced · ${when}` : 'Synced';
      tone = 'ok';
      title = 'Cloud sync is up to date. Click to sync now.';
      onClick = () => {
        void syncCloudNow();
      };
    }
  } else if (desktop.mode !== 'off') {
    label = desktop.busy ? 'Syncing…' : 'Desktop sync';
    tone = desktop.error ? 'error' : desktop.busy ? 'busy' : 'ok';
    title = desktop.error || 'Desktop sync active. Click to open Sync settings.';
  }

  return (
    <button
      type="button"
      className={`vault-card-detail sync-status-pill tone-${tone}`}
      title={title}
      onClick={onClick}
    >
      <span className="sync-dot" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

/** Notebooks, sections and pages starred to be at hand; kept in the vault. */
function Favourites() {
  const favourites = useFavourites();
  const setFavourite = useApp((s) => s.setFavourite);
  const openPath = useApp((s) => s.openPath);
  const revealFolder = useApp((s) => s.revealFolder);
  const selectEntry = useApp((s) => s.selectEntry);
  if (favourites.length === 0) return null;
  return (
    <section className="favourites" aria-label="Favourites">
      <div className="sidebar-section-head">
        <span>
          <Star size={12} strokeWidth={2} aria-hidden /> Favourites
        </span>
      </div>
      <ul>
        {favourites.map((path) => {
          const base = path.split('/').at(-1) ?? path;
          const isFile = /\.[a-z0-9]+$/i.test(base);
          const name = base.replace(/\.(md|canvas\.json)$/i, '');
          return (
            <li key={path}>
              <button
                type="button"
                className="nav-item"
                title={path}
                onClick={() => {
                  if (isFile) void openPath(path);
                  else {
                    void revealFolder(path).then(() => {
                      selectEntry(path);
                    });
                  }
                }}
              >
                {isFile ? <FileText {...ICON} /> : <Folder {...ICON} />}
                <span className="favourite-name">{name}</span>
              </button>
              <button
                type="button"
                className="icon-button favourite-remove"
                aria-label={`Remove ${name} from Favourites`}
                title="Remove from Favourites"
                onClick={() => void setFavourite(path, false)}
              >
                <X size={13} strokeWidth={1.75} aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
