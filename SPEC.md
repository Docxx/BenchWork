# BenchWork: Project Spec and Architecture

Oct 22, 2026 · Ray Price

## Overview

A local-first workspace combining OneNote's ease of use with Obsidian's power: notebooks, pages and pen writing that work on first launch, built on plain files, links and add-on modules. Researchers first, on a generic core that can expand later. **Name: BenchWork**.

**Target users:** PhD students, postdocs and lab researchers first, who currently split work across OneNote, Obsidian, Zotero, Excel, GoodNotes and shared drives. Students and general note-takers later, through other module packs.

**Design principles**

- **OneNote ease, Obsidian power:** notebooks, pages and pen writing out of the box; links, plain files and modules underneath.
- **Local-first:** all content lives as plain files in a folder (the vault) on the user's device. The app works fully offline.
- **Open formats:** Markdown, YAML, JSON and standard data files. Nothing locked into a proprietary database.
- **Progressive power:** backlinks, graph, tags and properties stay hidden until used. Beginners never see syntax.
- **Small core, optional modules:** the core does pages, ink, files and search well. Everything else is a module, grouped into packs by role, and can be disabled without breaking the core or deleting data.
- **Research first, generic core:** the core uses neutral terms (notebook, section, page). Experiments, datasets and references come in the Research pack, leaving room for other packs.
- **Cross-device:** Windows and Android tablet with S Pen first; macOS and iPad later, from the same codebase.
- **Not an institutional ELN:** a personal research hub. Official records stay in whatever system the institution mandates.

## Product decisions

Single user first, with live co-editing designed in from the start and built later. Decided 22 Oct 2026.

| Area         | Decision                                            | Consequence for the build                                                                                                                                              |
| ------------ | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Audience     | Single user (Ray) first                             | No accounts at launch; public-release polish later                                                                                                                     |
| Sharing      | Live co-editing, later                              | Editor built on TipTap's Yjs (CRDT) binding from phase 1, so co-editing reuses the same document model; sync server and accounts from phase 7                          |
| Data files   | Ask each time                                       | Small files copied into the vault, large ones linked with path and checksum; size threshold in Settings (default 50 MB)                                                |
| Data types   | CSV and Excel, images, PDFs                         | Previews for all three in core                                                                                                                                         |
| Spreadsheets | Light editing                                       | Edit cells, add columns, simple formulas; save back to CSV or XLSX                                                                                                     |
| Lab notebook | Free notes                                          | No locking; version history for recovery                                                                                                                               |
| Handwriting  | Searchable, convert to text, PDF annotation, shapes | Vector strokes; recognition on the tablet (ML Kit), text stored beside the strokes so the PC can search it; PDF annotations in a sidecar layer, original PDF untouched |
| References   | Zotero                                              | References module targets Zotero only at first                                                                                                                         |
| Interface    | Minimal                                             | Clean page, tools on demand; pen toolbar appears when the S Pen is detected                                                                                            |
| Organisation | Projects plus daily pages                           | A notebook per project; a Daily notebook with a page per day linking into projects                                                                                     |
| Tablet use   | Bench notes, papers, meetings, sketching            | Large touch targets, quick-capture button, PDF reader with pen, free layout pages                                                                                      |
| Licence      | Undecided                                           | Private repo; avoid GPL-only dependencies so any licence stays open                                                                                                    |

## Core app scope

### Native cloud replication history

Readable vault files remain the portable content and external-edit interface.
When Cloud sync is enabled, `.benchwork/relay/` additionally holds durable Yjs
replication history and recoverable export/import baselines. Unlike the search
index, that history cannot be reconstructed identically from Markdown. Missing
history blocks automatic reconnect; recovery is explicit. Backups retain history,
while device credentials and encryption keys remain outside the vault. The current
implementation and limits are described in [Cloud sync](docs/cloud-sync.md).

The core is a generic notebook app that works on first launch with no setup. Research features arrive as modules.

| Capability             | What it includes                                                                                                                                                                                                                                                        |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Navigation             | Notebook > Section > Page sidebar, mapped to folders and files; drag to reorder; section colours; recent pages                                                                                                                                                          |
| Editor                 | Block editor with no visible Markdown; `/` menu for headings, tables, checklists, images, ink and embeds; `[[` or `@` link autocomplete; paste screenshots; drag in files; autosave                                                                                     |
| Page types             | **Document page** (default): flowing text, where touching the pen to the page inserts an ink block at that point. **Free layout page:** text, pictures and ink in boxes placed anywhere, for sketches, diagrams and meetings; chosen per page, with a default per vault |
| Ink                    | Pen, highlighter and eraser in ink blocks and on free layout pages; pressure; palm rejection                                                                                                                                                                            |
| Links and organisation | Backlinks, tags, page properties and templates, hidden until first used                                                                                                                                                                                                 |
| Files                  | Images, PDFs and any file embedded or attached; previews for common types                                                                                                                                                                                               |
| Search and settings    | Full-text search across pages; Settings with theme, vault options and the **Modules** panel                                                                                                                                                                             |
| First launch           | Creates a vault with a sample notebook; asks "What do you do?" and enables the matching module pack                                                                                                                                                                     |

**Out of core:** experiments, datasets, references, manuscripts, Gantt, mind maps, inventories, advanced ink and sync beyond a shared folder. These arrive as modules, grouped into packs, with the Research pack first.

**Core acceptance test:** a new user installs the app, writes a page with typed text and pen notes, links two pages and finds both in search, offline, without opening any help.

## Add-on module system

Every add-on is a module with a manifest, registered at startup and switched on or off in **Settings > Modules**. Built-in modules ship with the app; a third-party module API can come later on the same contract.

**Rules**

- Disabling a module never deletes its data. Its files stay in the vault and reappear when re-enabled.
- Modules talk to the core only through the public module API, never core internals.
- A module may depend on another (Manuscript needs References); enabling it prompts to enable its dependencies.
- Each module stores its files in normal vault folders and its private state in `.benchwork/modules/<id>/`.
- With a module off, its content degrades gracefully: a `gantt` code block shows as plain text, an ink embed shows a placeholder.

**Module manifest (example)**

```json
{
  "id": "references",
  "name": "References",
  "version": "0.1.0",
  "description": "Zotero library, citation keys and literature notes",
  "dependsOn": [],
  "platforms": ["desktop", "tablet"],
  "defaultEnabled": false
}
```

**Extension points the core exposes**

| Extension point | Used for                                            | Example                  |
| --------------- | --------------------------------------------------- | ------------------------ |
| Commands        | Actions in the command palette and menus            | "Insert citation"        |
| Views           | Sidebar panels and full-page tabs                   | Gantt chart tab          |
| Block renderers | Rendering custom blocks inside pages                | `mindmap` block          |
| File handlers   | Opening custom file types                           | `.ink.json` pages        |
| Page types      | New frontmatter `type` values with templates        | `type: stock`            |
| Settings panel  | The module's own options                            | Zotero API key           |
| Index hooks     | Adding fields to the search index                   | Citation keys searchable |
| Lifecycle       | `activate()` and `deactivate()` with clean teardown | Stop sync timers         |

## Planned add-ons

Ten modules, all off by default, ordered by build priority. Onboarding enables a pack by role: the Research pack switches on Lab notebook, References, Data viewer, Planner and Inventory, plus the experiment and dataset page types.

| Module               | What it does                                                                                                      | Likely libraries    | Depends on  |
| -------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------- | ----------- |
| Lab notebook         | Daily pages linking into projects, protocol templates, version history; free editing, no locking                  | Core only           | None        |
| References           | Zotero sync (Web API or Better BibTeX), `[@citekey]` citations, literature notes, `.bib` export                   | citation-js         | None        |
| Handwriting          | Advanced ink on top of core pen writing: lasso, shapes, handwriting-to-text search (ML Kit), PDF annotation       | perfect-freehand    | None        |
| Data viewer          | CSV and Excel with light editing (cells, columns, simple formulas), quick plots, image previews, dataset gallery  | SheetJS, Plotly.js  | None        |
| Manuscript           | Assemble notes into a manuscript; figure and table numbering; word counts; export to Word and PDF with CSL styles | Pandoc              | References  |
| Planner (Gantt)      | Tasks and experiments on a timeline, dependencies, milestones                                                     | Frappe Gantt        | None        |
| Mind maps and canvas | Mind maps from outlines; free canvas linking notes, images and datasets                                           | Markmap, React Flow | None        |
| Inventory            | Stocks, reagents, antibodies; fly crosses and flip reminders                                                      | Core only           | None        |
| Analysis bridge      | Run local Python scripts (for example Buzzz) on a dataset and attach outputs; desktop only                        | Tauri shell API     | Data viewer |
| Tasks and Kanban     | Checklists across notes, a Kanban board, due dates                                                                | Core only           | None        |

**AI module (spec, 28 Nov 2026):** a second brain in a side panel that answers from the whole vault with sources, reads papers, helps at the bench and helps with writing and planning. It uses a cloud model, only ever suggests changes, and reaches other modules through tools they register. See [ai-module.md](docs/ai-module.md).

**Later, outside the module list:** full multi-device sync (see Architecture) and the Apple port (iPad and macOS).

## Architecture

One TypeScript codebase in a Tauri 2 shell, building native apps for Windows, macOS, iPad and Android from the same code. Plain files are the source of truth; a local SQLite index makes them fast to search and is rebuilt on each device.

**Layers, top to bottom**

1. Add-on modules (toggled in Settings)
2. Module API: commands, views, renderers, file handlers, index hooks
3. Core app (React + TypeScript): notebooks, block editor, ink and canvas, search, module registry
4. Tauri backend (Rust): file access, file watcher, SQLite index
5. Vault folder (source of truth), synced with other devices

Modules sit on top of the core and call it only through the module API, so switching one off never touches the vault.

**Stack**

| Layer       | Choice                                                      | Why                                                                                                           |
| ----------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| App shell   | Tauri 2                                                     | Desktop and mobile from one codebase; small installs; Rust backend for file access                            |
| UI          | React + TypeScript                                          | Largest library ecosystem for the add-ons; Claude writes it fluently                                          |
| Note editor | TipTap (ProseMirror) block editor on Yjs, saved as Markdown | OneNote-style editing with no visible syntax; slash menu; custom ink, data and embed blocks; co-editing ready |
| Ink         | Pointer Events with pressure + perfect-freehand on canvas   | S Pen and Apple Pencil pressure, tilt and palm rejection via `pointerType`                                    |
| Index       | SQLite with FTS5 full-text search                           | Fast search, backlinks and queries; disposable and rebuildable                                                |
| State       | Zustand                                                     | Simple, module-friendly store                                                                                 |
| Tests       | Vitest (unit), Playwright (end-to-end)                      | Lets Claude Code check its own changes                                                                        |

**Flutter considered:** better ink performance, but weaker editors and far fewer libraries for Gantt, mind maps and citations. Revisit only if ink latency in the web view proves unacceptable.

**Vault layout**

```
MyVault/
  .benchwork/
    config.json          # vault settings, enabled modules
    modules/<id>/        # module private state
    index.sqlite         # local only, never synced
  Daily/
    2026-10-22.md
  LPS model/             # notebook (folder)
    _section.yaml
    Experiments/         # section (folder)
      2026-10-21 LPS dose.md
    Data/
      climbing-day7.csv
      climbing-day7.dataset.yaml
    ink/
      2026-10-21-sketch.ink.json
  references/
    library.bib
    smith2024-tau.md
  templates/
  attachments/
```

**Sync, in two stages**

1. **Folder sync (phase 4):** the vault syncs between PC and Android tablet with Syncthing. The app excludes `index.sqlite`, detects conflict copies created by the sync service and offers a side-by-side merge.
2. **Native sync (phase 7):** begin with a desktop-hosted local HTTPS service for saved vault files, authenticated device pairing and preserve-both conflict handling. The PC stays awake with BenchWork running; Android reconnects while the app runs. Hidden/device-local files and large datasets are excluded. This first transport keeps ordinary files authoritative and does not claim CRDT merging. Next, add durable Yjs history and reviewed end-to-end encrypted envelopes before a cloud relay, followed by live co-editing and accounts. Accounts now connect devices to the relay: a username and password, with keys made on the device, so a new device signs in and syncs with no pairing step ([Cloud sync](docs/cloud-sync.md)). See [Desktop Sync](docs/desktop-sync.md) for the local-network transport.

**Large data:** raw imaging, DAM and video files stay on lab or university storage. The vault holds a dataset record with path, checksum and metadata, so notes link to data without copying it into sync.

## Data model

Every object is a file with a stable UUID in its frontmatter, so links survive renames and moves.

| Object             | Stored as                                  | Key fields                                                                                                    |
| ------------------ | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Page               | `.md` with YAML frontmatter                | `id`, `type`, `project`, `tags`, `created`, `modified`                                                        |
| Notebook / section | Folder + optional `_section.yaml`          | `colour`, `order`                                                                                             |
| Free layout page   | `.md` with `layout: free`                  | A hidden `<!-- box x y w h colour -->` marker before each box's blocks                                        |
| Canvas             | `.canvas.json` (Mind maps module)          | Cards linking notes, images and datasets, with `x`, `y`, `width`, `height`                                    |
| Experiment         | `.md`, `type: experiment` (Research pack)  | `aim`, `date`, `protocol`, `conditions`, `genotypes`, `datasets[]`, `status`                                  |
| Dataset            | `.dataset.yaml` sidecar (Research pack)    | `id`, `files[]` (path, size, sha256), `external` path, `instrument`, `acquired`, `experiment`, `description`  |
| Ink                | `.ink.json`, embedded with `![[...]]`      | `strokes[]` (`id`, `tool`, `colour`, `width`, points: x, y, pressure, t), `width`, `height`, `recognisedText` |
| PDF annotations    | `<file>.pdf.annot.json` sidecar            | `page`, `strokes[]`, `highlights[]`; original PDF untouched                                                   |
| Reference          | `references/<citekey>.md` + `library.bib`  | `citekey`, `zoteroKey`, `doi`, `title`, `authors`, `year`                                                     |
| Protocol           | `.md`, `type: protocol`                    | `version`, `supersedes`, `steps`                                                                              |
| Link               | `[[wikilink]]` or `![[embed]]` in Markdown | Resolved by UUID or path in the index                                                                         |
| Index              | `.benchwork/index.sqlite`                  | Tables: `notes`, `links`, `tags`, `datasets`, `fts`; derived, rebuildable                                     |

**Experiment page (example)**

```markdown
---
id: 8f3c2a1e-4b7d-4e2a-9c11-2d5f6a7b8c90
type: experiment
project: LPS-model
date: 2026-10-21
aim: Dose response of LPS on climbing at day 7
protocol: '[[LPS feeding v3]]'
genotypes: [w1118, elav>tau]
datasets: ['[[climbing-day7]]']
status: running
tags: [lps, climbing]
---

## Notes

Flies transferred 10:30. ![[2026-10-21-sketch.ink]]
```

## Build roadmap

Nine phases, each ending in something usable. Phase 2 is the first point of daily use; tablet and handwriting arrive in phase 4. The live checklist is `ROADMAP.md`.

0. **Skeleton.** Tauri + React app; open or create a vault; file tree; Settings page; module registry with a Modules panel and on/off toggles. _Exit: app builds on desktop, a dummy module toggles on and off._
1. **Notes core.** Block editor (TipTap on Yjs) saving Markdown, notebook and section sidebar, Daily notebook, sample notebook on first launch, frontmatter, wikilinks, backlinks, tags, templates, SQLite index and full-text search. _Exit: lab notes written and searched on desktop._
2. **Research core.** Projects, experiment page type, dataset records with checksums, copy-or-link attachments, CSV, Excel, image and PDF previews. _Exit: an experiment links to its data and both turn up in search._
3. **First modules.** Lab notebook and References (Zotero). _Exit: daily pages with citations from the Zotero library._
4. **Tablet and ink.** Android tablet build with S Pen support, touch-friendly layout, pen writing in ink blocks and on free layout pages, Handwriting module, folder sync with conflict handling. _Exit: a note started on desktop is finished with a pen on the tablet._
5. **Writing and planning.** Manuscript export via Pandoc, Planner (Gantt), Mind maps and canvas, Data viewer with light editing. _Exit: a chapter draft exported to Word with formatted citations._
6. **Lab tools and polish.** Vault backups, Tasks and Kanban, Inventory, PDF annotation and handwriting-to-text, Analysis bridge, onboarding with module packs. _Exit: a week of lab work, from flips on today's page to a backup restored._
7. **Own sync and co-editing.** Native Yjs sync with end-to-end encryption, then live co-editing with accounts. Comes before the Apple port, as iPads cannot run Syncthing. _Exit: two devices edit the same vault without conflict copies._
8. **Apple port.** macOS and iPad builds with Apple Pencil, signing and TestFlight. _Exit: BenchWork runs on an iPad from the same codebase._

## Development

Project conventions are in `CLAUDE.md`; unfinished work is tracked in `ROADMAP.md`.

Install Node.js, pnpm, Rust and the Tauri 2 prerequisites (on Windows, Visual
Studio Build Tools with the C++ workload). Android builds also need Android
Studio, the SDK, NDK and JDK, plus USB debugging enabled on the device.

- `pnpm install`: install JavaScript dependencies.
- `pnpm dev`: run the browser development server.
- `pnpm tauri dev`: run the desktop application.
- `pnpm test`: run the TypeScript and Rust tests.
- `pnpm lint`: check types, lint rules and formatting.
- `pnpm test:e2e`: run browser workflow tests.
- `pnpm build`: check types and build the web application.

Test device-specific workflows on real hardware before marking their acceptance
checks complete. See [preview testing](docs/preview-testing.md) for distribution
and feedback, and [BenchWork Next](docs/benchwork-next.md) for the experimental edition.

## Risks and open decisions

### Research workflow expansion, 31 October 2026

Ray requested an Experiment Hub and all five connected additions: Protocol Runner,
Sample Tracker, Equipment Planner, Research Questions and Meeting Organiser, before
native sync. Their files, module boundaries and review-first planning behaviour
are documented in [research-workflows.md](docs/research-workflows.md).
The Research pack includes the new modules. Existing vaults enable them explicitly;
turning a module off leaves its records intact. Equipment reservations are local
plans and do not submit bookings to outside systems.

The two biggest risks are sync conflicts and ink responsiveness on tablets; both are deferred to phase 4 or later so the core is usable first.

| Risk                                | Impact                                   | Mitigation                                                                                           |
| ----------------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Sync conflicts and data loss        | Lost notes or ink                        | Folder sync with conflict detection first; Yjs sync later; automatic local snapshots from phase 1    |
| Ink latency in the web view         | Writing feels laggy                      | Prototype a pen canvas early in phase 1 as a spike; Flutter fallback for the ink view only if needed |
| Apple port needs macOS              | No iPad build or signing from Windows    | Android first; platform code behind adapters; borrow a Mac or use a macOS CI runner at port time     |
| Mobile file access to cloud folders | Android cloud apps do not mirror folders | Syncthing between PC and tablet in phase 4; native sync before the Apple port                        |
| University-managed PC               | Admin prompts block installs and builds  | Admin By Request for installs; consider a personal PC for development                                |
| Scope creep                         | Competes with thesis time                | Strict phase order; no module work before phase 2 exit                                               |
| Mistaken for an official ELN        | Compliance gap                           | State the scope in the app; export notebook pages as PDFs for the official system                    |

**Decided:** name BenchWork; Android first (Galaxy Tab S10, S Pen), Apple later; single user first, live co-editing later; Zotero for references; minimal interface.

**Open decisions**

- [x] Folder sync for phase 4: Syncthing (decided 28 Oct 2026); native sync moved to phase 7 (decided 28 Oct 2026)
- [x] Tablet vault access: All files access, so the vault is an ordinary folder that Syncthing also writes to (decided 28 Oct 2026); revisit for a store release
- [x] No separate canvas page type: pen writing goes on free layout pages and in ink blocks (decided 28 Oct 2026)
- [ ] Licence: undecided; private repo for now
- [x] Zotero connection: Web API key or local Better BibTeX. Decided 23 Oct 2026: Better BibTeX keeps a CSL JSON export in the vault, which the References module reads. Added 27 Nov 2026: a Zotero Web API key (read only, kept in each device's secure storage) brings in collections, tags and new papers; the module writes them to `references/zotero-library.json` in the vault, keeping existing citation keys, and the Better BibTeX file stays as the fallback
