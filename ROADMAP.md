# BenchWork roadmap

Current phase: **Phase 7: Own sync and co-editing**.

Only unfinished work is listed here. Completed work remains in Git history;
architecture is in [SPEC.md](SPEC.md) and feature guides are in `docs/`.

## Phase 6: Lab tools and polish

- [ ] Exit check: a week of lab work: flips and tasks on today's page, a paper annotated with the pen on the tablet and its notes found on the PC, analysis outputs attached to a dataset, and a backup restored

## Tweaks before Phase 7

- [ ] Checked on the tablet: Home, Lab tools beside a page, and papers fetched over the tablet's connection

## Polish before Phase 7

- [ ] Checked on the PC: no title bar, resizing the window, papers fetched, Word opened
- [ ] Checked on the tablet: widgets, themes and the planner with the pen

## Experiment notes (0.30.5)

- [x] A schema for hand-written experiment notes: frontmatter keys, groups read from the Work Done table, and a check that runs on demand
- [ ] Ray's review of the keys and the check against a month of real notes

## Canvas to PDF (0.30.8)

- [x] Export a canvas as a PDF drawn from the file, not the screen: cards, arrows, labels and pictures, sharp at any size
- [x] Snip to PDF: drag a box over any part of the map, however far out it is zoomed, and save just that part at full sharpness
- [x] Export the selected cards on their own
- [ ] Checked on the PC with a real mind map, printed and dropped into the thesis

## Research workflow additions requested 31 October 2026 (0.12.0)

- [ ] Real tablet and week-of-lab-work acceptance check for the connected workflow

## Outlook module (0.14.0)

- [ ] University IT app registration / consent and live-account acceptance check

## Connected reading, analysis and writing (0.14.0)

- [ ] Real Python/R environment and tablet acceptance checks for the connected workflow

## Workspace refinements and Cloud storage

- [ ] Live provider sync and large-dataset acceptance check

## Teaching and Creative pack

- [ ] Desktop projector and tablet acceptance checks

## Label Studio

- [ ] Automatic companion library synchronisation with the desktop
- [ ] Native tablet Bluetooth acceptance check

## Sync work

- [ ] Native desktop-to-tablet local-network acceptance check

## Private encrypted cloud relay (0.18.0)

- [ ] Full research-vault acceptance, including ink erasure, rename/delete and backup restoration

## Account sign-in and automatic device sync

- [ ] Checked on the PC and the tablet with the 700 MB research vault

## Sync planning

- [ ] Live co-editing with accounts
- [ ] Choose the server host (self-hosted or a low-cost cloud host)

## Personal modules: Fly room

- [x] One home per fact: role, pathway, induction, readout, what the transgenes show, other names, vials, quarantine end, when it was last checked, and what is taken on trust
- [x] Fly lines page built from the stock records, written only between its markers
- [x] Stock list: dead stocks move to an archive, filters by kind (Gal4, GeneSwitch, UAS and more) and use, export as Excel or PDF, no flip or place columns
- [x] Check records, run when asked: lines entered twice, lines named with no record, places that disagree, and what a stand-in could not find
- [ ] Check records run against the real 25 stocks on the PC, and the three known index errors answered
- [ ] Stocks imported from the Drosophila Lab Manager export
- [ ] Checked on the PC and the tablet
- [x] Transgenic line guide: timeline with today, the step on hand with its cross and counts, other steps folded
- [x] Line plan and progress exported as a PDF for meetings
- [x] Completing a line step sets up its crosses (one per vial) on the Crosses page, with cross labels whose QR code opens the cross
- [ ] Line guide and PDF checked with the real plans on the PC

## Tweaks, 13 Nov 2026 (0.17.0)

- [ ] Checked on the PC and the tablet

## Main app: big canvases and richer cards (0.23.0)

- [ ] Checked on the tablet

## Main app: a calmer knowledge graph (0.23.0)

- [ ] Checked on the tablet

## Main app: still graph, folder sorting, clearer mind maps (0.24.0)

- [ ] Checked on the tablet

## Fly stocks and labels on the phone

- [x] Relay carries readable cards: fly stocks and labels
- [x] Fly room sends stocks; saving a label sends it
- [x] The label app signs in to the account and brings in labels
- [x] A scanned vial opens its stock in the label app
- [ ] Checked in the fly room with real vials

## References: Zotero account and library page

- [ ] Checked on the PC with the real Zotero account: collections, tags, new papers, and old citation keys kept
- [ ] Checked on the tablet: the library seen through the vault copy, without a key
- [x] Checked on the PC: a PDF the publisher refuses, fetched through the browser window after signing in
- [ ] The browser window on the tablet

## AI module (spec in [ai-module.md](docs/ai-module.md))

- [ ] Open questions answered: voice, phone
- [x] Ask before adding `@anthropic-ai/sdk`
- [x] Core: `ctx.search`, `ctx.web.fetch`, the assistant tool registry
- [x] Ask my vault: side panel, settings (key, model, limit, private folders), answers with source chips, conversations saved as pages
- [ ] Ask my vault checked with a real API key on the PC
- [x] Morgan actions core: options in other modules shown only while Morgan is on, pictures and PDFs, structured answers
- [x] Handwriting to lab note: picture of the ink and recognised text in, a lab note suggestion out
- [x] Paper to mind map: summary, findings and figures suggested on the right branches
- [x] Reading and bench tools and options: PDF summaries, what my notes say, Fly room, References and Protocol Runner tools, check a cross, stocks for a line plan, compare runs, branches from my notes
- [x] Evidence Shelf and comparing papers with Morgan (step five)
- [x] Draft a reading note from a PDF: findings and methods, lines worth quoting, and relevance to my work, ticked and added to the paper's literature note
- [x] Page summary and Meetings options
- [x] Writing step one: Morgan on pages, Summarise this page, Draft from my notes with library citations
- [x] Writing step two: citation check with keys only from the library
- [x] Morgan makes changes when asked: edit, add to and create pages, sections, rename, move, recycle (confirmed) and record fields, each with Open and Undo; setting to switch off
- [ ] Morgan changes checked with a real API key on the PC
- [x] Writing step three: outline page from a mind map
- [x] Writing step four: meeting prep, action items to Tasks
- [x] Writing step five: weekly summary
- [x] Biology step one: cross scheme search, from stocks to a target genotype (Fly room, code only)
- [x] Biology step two: Design a scheme tab, save as a line plan, Morgan explains a scheme
- [x] Biology step three: gene data (fly genes, Alliance orthologs and diseases), kept for a month, and Morgan's orthologs tool
- [x] Biology step four: Genes widget beside pages, with Add to page
- [x] Biology step five: spaced repetition in Study Arcade, Cards due today, Make flashcards with Morgan
- [x] Biology step six: viva simulator with a feedback page
- [x] Security check: private folders kept out of every option and module tool
- [ ] Meaning search, only if keyword search proves not enough
- [ ] Checked on the PC and the tablet

## Phase 8: Apple port

- [ ] macOS build (needs a Mac or macOS CI runner)
- [ ] iPad build with Apple Pencil support
- [ ] Apple developer account, signing and TestFlight
