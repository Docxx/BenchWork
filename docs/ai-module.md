# AI module: the second brain

Status: **phase one built** (28 Nov 2026): ask my vault, with sources. Phases two to four are
still plans. The module lives in `src/modules/ai/`.

The AI module answers questions from the whole vault, reads papers alongside you, helps at the
bench and helps you write and plan. It is a module like any other: off by default, switched on
in Settings > Modules, and switching it off leaves every file as it was.

## Decisions

| Question             | Decided                                                                                                   |
| -------------------- | --------------------------------------------------------------------------------------------------------- |
| Where the model runs | A cloud model (Claude), on the PC and the tablet                                                          |
| What it may change   | What you ask it to change, each with Undo (decided 1 Dec 2026); actions still end in suggestions          |
| Jobs in scope        | Ask my vault, reading papers, bench and Fly Room, writing and planning                                    |
| How it appears       | A side panel that opens on demand and knows the page, PDF or record you have open                         |
| Conversations        | Always saved, one page each, in the `Morgan` folder                                                       |
| Spending             | Stops at $10 a month by default; the limit is a setting, 0 means none                                     |
| Private folders      | None to start with; chosen in the Morgan settings                                                         |
| Module id and name   | `ai`, shown as **Morgan**, after Thomas Hunt Morgan of the first fly room ("AI" stays in the description) |
| Licence              | `@anthropic-ai/sdk` is Apache-2.0 (MIT before 1.0), so it fits the no-GPL rule                            |

## Principles

1. **Your files stay the record.** Answers, summaries and drafts become ordinary pages only when
   you keep them. Nothing the AI makes is hidden inside the index or the module's folder.
2. **Every answer shows its sources.** Each claim links to the page, the PDF page, the reference
   or the record it came from. When the vault holds nothing to back a claim, the answer says so
   plainly instead of filling the gap.
3. **Act when asked, with undo.** When you ask Morgan to do something ("tick off the PCR",
   "make a page for Friday's meeting", "move my old notes to Archive"), it makes the change
   through the normal app and shows it in the panel with **Open** and **Undo**. It never changes
   anything just to answer a question. A copy of each page or record is kept in page history
   before it changes, and recycling still asks first in BenchWork's own dialog. The setting
   **Make changes when I ask** turns this off, and Morgan then only suggests. Actions offered by
   modules (see below) still end in a suggestion you accept. Until 1 Dec 2026 this principle
   was "Suggest, never act".
4. **Private folders stay out.** Folders you mark private are never read, never searched and
   never sent. Receipts are private by default.
5. **Hidden until used.** No AI buttons on pages until the module is on, and the panel stays
   closed until you open it.
6. **Modules teach it their jobs.** The AI never reads another module's files directly. Each
   module offers named actions (tools) through the core API, so Fly Room answers stock questions
   with its own rules for genotypes.

## What it does

### Ask my vault

- Questions in plain words: "What did I decide about the Toll readout, and when?", "Which papers
  in my library used DptA-mCherry in larvae?", "Where is the Myd88 stock?"
- The answer streams into the panel with source chips under each paragraph. A chip opens the
  page at the heading, the PDF at the page and highlight, or the record.
- Scope buttons above the box: **This page**, **This notebook**, **Whole vault**.
- Follow-up questions keep the conversation. A conversation can be kept as a page (see Open
  questions) or thrown away.

### Reading papers

- With a PDF open: **Summarise**, **Methods and strains**, **Key claims**, **Compare with…**
  another paper in the library.
- Claims and methods can be sent to the Evidence Shelf as evidence cards, each linked to its
  PDF page, through the existing reading actions (`ctx.reading`).
- "What in my library disagrees with this?" searches your references and notes for conflicting
  results and lists them with sources.
- PDFs are sent to the model as documents with citations switched on, so each quoted passage
  comes back with its page number and maps straight to a BenchWork PDF link.

Built in phase two step five, on the PDF reader (from References):

- **Find claims and methods:** Morgan gives the paper's main claims and key methods, each in
  one sentence with its quote and page. The panel lists them to tick (a suggestion's `pick`),
  and **Send to the Evidence Shelf** files each one ticked as an evidence note in
  `Research/Evidence`: the quote, a link to its page (`[[paper.pdf#page=N]]`, without a
  highlight), the claim under Main finding or the method under Methods and limitations, the
  paper's citation key where the PDF is linked to one, and the tag `morgan`. The note says to
  check the quote against the page. Notes with the citation key show in Paper comparison too.
- **Compare with another paper:** choose a second PDF from the reading library; both go to
  Morgan, which compares what each asked, methods, where they agree and disagree, and what it
  means for the person's work, with pages. The answer stays in the panel.
- **Draft a reading note:** Morgan reads the paper and gives back a draft in three parts:
  findings and methods (question, method, result, caveat), the lines worth quoting with their
  pages, and how it bears on the person's own work, which it works out by searching the vault
  first. The panel lists every part to tick, and **Add to the literature note** adds the ticked
  ones to the paper's literature note in `references/`, under a dated `## Reading note draft`
  heading of its own. Nothing already written is changed, and the note is made from the library
  reference if it does not exist yet. The relevance section says in the note that it is Morgan's
  reading and not the paper's claim, and the panel asks for the quotes to be checked against
  the pages.
- The note records the paper it was drafted from in its own properties (`pdf` and
  `pdfSha256`), so a literature note and its PDF are linked in the vault itself rather than
  only by their names. A PDF with no citation key yet is matched to a reference by tapping one
  from the library, and that link is kept.
- Citations from the API's document blocks (quotes checked against the PDF) are not used yet:
  Morgan quotes in its own answer, and the note asks the person to check it.
- **Add a paper to a mind map:** a summary, the main findings and the figures, placed on the
  right branches. See [Paper to mind map](#paper-to-mind-map).

### Bench and Fly Room

- **During a protocol run:** "How long is this incubation?", "What comes after the wash?",
  answered from the protocol being run, with the step highlighted.
- **Run notes:** handwritten notes from a run, once recognised, turned into a structured run
  note as a suggestion.
- **Handwriting to lab note:** a "Make a lab note" option on handwritten pages. See
  [Handwriting to lab note](#handwriting-to-lab-note).
- **Stocks:** "Which stocks carry CyO?", "What is due a flip this week?", "Where is Drs-GFP
  kept?", answered by Fly Room's own actions.
- **Crossing checks:** reads a line plan and checks each cross against the stock genotypes and,
  on request, FlyBase. It flags problems such as a transgene placed on the wrong chromosome or
  a balancer that cannot be followed, with the reason and the source.
- **Tidying:** flags stocks recorded twice and stocks with no label code.

### Writing and planning

- **Draft from notes:** "Draft the methods for the reporter cross" writes a draft from the
  chosen pages, citing only references in your library as `[@citekey]`. It appears as a
  suggestion to insert at the cursor.
- **Citation check:** marks sentences in a manuscript that make a claim with no citation, and
  offers references from your library that might support them.
- **Outline from a mind map:** turns a mind map into a chapter outline page.
- **Supervisor meeting prep:** gathers what changed since the last meeting note (runs, results,
  papers read, tasks done and overdue) into a draft agenda.
- **Action items:** after a meeting note, suggests tasks with dates, to add to Tasks.
- **Weekly summary:** on request, a short summary of the week: flips due, runs left open,
  papers unread, deadlines. Never sent or scheduled without being asked.

Built in phase three step one:

- Morgan's options for a page sit in the page's top bar, beside the page buttons, and show
  only while Morgan is on (core draws them, as it does for drawings).
- **Summarise this page** sends the page (up to 40,000 characters, never from a private
  folder) and suggests a summary: **Add to the top of the page** puts it in a quote box headed
  **Summary** after the title, replacing an earlier one, or **Add as a new page**.
- **Draft from my notes…** opens the question box with "Draft " for the person to finish (an
  option with `typeFirst`). How to draft goes with the question but is never shown
  (`guidance`): from the person's notes only, citing only keys from their library as
  `[@key]`, with `[to check: …]` for gaps. Keys not in the library, checked with the
  References module's own tool, are listed to check. **Add to the end of this page** or **Add
  as a new page**.
- Core: `ctx.app.changePage` changes a page's text safely (an open page is saved first), and
  `appendToPage` now uses it.

Built in phase three step two:

- **Check citations** on a page (from References): the page goes to Morgan as an attachment
  (`kind: 'page'`, checked against private folders like any other), and Morgan lists
  sentences that make a claim with no citation, each with up to three keys from the library.
  Keys not in the library are dropped before anything is shown. The person ticks which to
  cite, and **Add citations** puts `[@a; @b]` after each ticked sentence, before its closing
  full stop, as Pandoc writes it. Sentences with nothing in the library to support them are
  listed to check. A sentence no longer in the page as written is left alone, with a note.
- Summarise this page now sends the page as an attachment too.

Built in phase three step three:

- **Make an outline page** on a map (from Mind maps): the whole map, or the branch under the
  one card chosen. Morgan is given the map as an indented tree, each card with what it links
  to (pages, links, PDF pages), and reads the linked notes. It suggests an outline: `## `
  headings in the order the argument should run, a line or two under each, and a "Draw on:"
  line of `[[note]]` links and `[@key]` works. Keys not in the library are listed to check.
- **Add as a new page** puts it beside the map; **Add as a new page, linked on the map** also
  adds a page card under the chosen card (or beside the map), placed clear of the others.
- The existing "Create writing outline" button stays as it was: it copies the branches
  without reading anything.
- A map whose arrows form a loop still gives its whole tree.

Built in phase three step four:

- Tools: **Tasks** (open, overdue, done or all, by words or person, with due dates, who and
  page; done tasks carry no date they were done) from Tasks, and **Meetings** (newest first,
  by person or words) and **a meeting in full** from Meeting Organiser.
- **Prepare for this meeting** on a meeting record: Morgan is given this meeting and the last
  one before it (sharing someone if there is one, else the latest), and uses the tools to find
  what changed since: runs, notes, papers, tasks done and overdue, and whether last time's
  follow-ups were done. It suggests a draft agenda as plain lines with `[[note]]` links;
  **Add to the agenda** puts it after any agenda already there.
- **Pull out the actions** on a meeting record, and on any page (both from Meeting
  Organiser). Morgan lists the actions agreed, each with who and a date only if the notes say
  so; the person ticks which to keep. From a meeting, **Add as follow-up tasks** writes them
  as tasks (`@person`, `📅 date`, with an id so they are never added twice) on the meeting's
  follow-up page, or today's daily page, and adds them to its follow-ups. From a page, **Add
  as tasks on this page** puts them under an "Actions" heading. Either way Tasks shows them.

Built in phase three step five:

- **Summarise my week**, a button in Morgan's panel before a conversation starts, and the
  command "Summarise my week with Morgan". Only on request: nothing is sent or scheduled by
  itself. Morgan is told the week (Monday to Sunday) and the seven days ahead, and uses the
  tools of whichever modules are on: pages and records changed this week, runs, meetings,
  tasks overdue and due, stocks due a flip, and papers. The answer comes in the panel as
  usual, under Done, Still open, Coming up and Papers (only those with something in them),
  ending with what most needs doing next.
- A drawing's options, such as "Make a lab note", now show when Morgan starts after the
  drawing is already on screen, without moving the pointer away and back.

### Biology-aware features

Four features that know about flies and about a PhD. The genetics and gene data come from
code and curated databases, not from the model: Morgan explains, chooses and words things,
but never works out a cross or an ortholog from memory.

#### Ortholog annotation

A fly gene named in a note gets its human orthologs and their disease associations, in the
style of a DIOPT lookup.

- **Where:** a **Genes** widget beside pages lists the fly genes on the open page. Each shows
  its human orthologs, best first, with how many prediction methods agree (the DIOPT score)
  and whether it is the best match both ways, and the human diseases linked to each
  ortholog. Links go to FlyBase and the Alliance page.
- **Which words are genes:** FlyBase gene symbols, matched as written (case matters), so
  `Myd88`, `Drs` and `spz` match but ordinary words do not. Symbols shorter than three letters
  and symbols that are also common English words are only matched when linked or written as
  code. Genes in Fly room genotypes on the page count too.
- **Nothing is written by itself:** "Add to page" puts a short ortholog line under the
  gene's first mention, as a suggestion like any other. The widget alone changes no file.
- **Data:** the Alliance of Genome Resources API, which carries DIOPT-based orthology with
  scores and Disease Ontology annotations in one place, free and without a key. The gene
  symbol list comes from FlyBase's published files. Both are cached in the disposable index
  folder and refreshed monthly; with no internet, the cache is used. The exact endpoints are
  confirmed when this is built.
- **Privacy:** only gene symbols and IDs are sent, never note text.
- **Morgan:** an `orthologs` tool, so "What is the human ortholog of Myd88, and is it linked
  to disease?" is answered from the same data, with the source.
- **Module:** part of Fly room (personal), since it is fly-specific. It works without Morgan.

#### Viva simulator

Examiner-style questioning drawn from the person's own chapters and data.

- **Starting:** a **Viva practice** view. Choose the chapters (manuscript pages), and
  optionally runs, evidence notes and papers to draw on; the examiner's manner (supportive,
  typical, tough); and the length (such as 10 main questions, about 30 minutes).
- **How it runs:** Morgan asks one question at a time, as an examiner would: why this
  approach, what a result means, what else could explain it, what the limits are, how it fits
  the field. Each answer is weighed against the chapters and data. A weak, vague or wrong
  answer gets a follow-up that pushes on it; a strong one moves on. Questions cite the part of
  the thesis they come from.
- **Answers:** typed, or spoken on the tablet once voice is decided.
- **Afterwards:** a feedback page in the Morgan folder: each question and answer, what was
  strong, what was weak and why, and what to reread, linked to the chapters. Weak points can
  become flashcards.
- **Cost:** the chapters are sent once and cached, so each later turn is cheap. About $1 to
  $3 for a 30-minute session on Opus, less on Sonnet. The spend limit applies.

#### Viva flashcards

Spaced-repetition cards made from reading notes and key papers.

- **Making cards:** "Make flashcards" on a page, a PDF, the Evidence Shelf or a viva
  feedback page. Morgan suggests question-and-answer cards (definitions, findings with their
  evidence, methods, numbers worth knowing), each linked to its source. The person ticks
  which to keep, and they go into a Study Arcade set.
- **Spaced repetition:** added to Study Arcade itself, so it works for any set, with or
  without Morgan. After each card the person says how well they knew it (again, hard, good,
  easy), and the next review is set by a simple SM-2 style schedule. A "Cards due today"
  widget shows the count and opens a review.
- **Storage:** cards stay in the set's file in the vault; review history is kept beside it,
  so it syncs between the PC and the tablet.

#### Cross scheme designer

Give it a target genotype and it works out the full cross scheme.

- **The planner is code:** Fly room's genetics engine searches for the shortest scheme from
  the stocks in the collection to the target genotype, generation by generation: which flies
  to cross, which balancers keep each allele, and which progeny to pick. It handles the X, 2
  and 3, balancers and dominant markers, lethal combinations, and males for X-linked alleles.
  Where two alleles must end up on the same chromosome, it adds a recombination step with a
  screening note rather than pretending it is a simple cross.
- **What it gives:** the number of generations; for each step, the parents (stock or earlier
  progeny), the cross written out, the share of progeny wanted, and a selection key (the
  markers to select for and against, and virgins or males); timings at the chosen
  temperature; and the stocks needed that are not in the collection.
- **Where:** a **Design a scheme** tab in Fly room. Type or build the target genotype, and
  choose the temperature and any stocks to prefer or avoid.
- **Morgan:** explains the scheme in plain words, answers "why this balancer?", and can
  suggest a target from a note ("the genotype for the Toll reporter experiment"). The scheme
  can be saved as a transgenic line plan, so it is tracked like any other plan.
- **Checks:** each step's progeny is worked out with the same cross engine as the planner,
  so the scheme and the planner never disagree.

### Phase four plan

Six steps. Genetics and gene data are code and curated data first; Morgan comes last in each
feature, so everything except the viva works with Morgan off. No new dependencies are
expected; any that turn out to be needed are asked about first.

1. **Cross scheme search** (Fly room, code only). `src/personal/flyroom/scheme.ts`:
   `designScheme(target, stocks, options) -> Scheme | { reason }`. A breadth-first search,
   generation by generation (at most five), over crosses of stocks and earlier progeny. Only
   stocks that carry a target allele, a balancer or a dominant marker take part, which keeps
   the search small. Every cross is worked out with the existing `cross()`, so the planner
   and the scheme agree. A progeny class counts only if it can be picked by sight: its
   markers (and sex, and virgins where needed) set it apart from its siblings. Alleles that
   cannot be seen are followed through the balancer on the other copy. Two alleles wanted on
   the same chromosome copy give a recombination step with a screening note, as the engine
   does not model recombination. Tests use real schemes from the fly room.
2. **Design a scheme tab.** Type or build the target genotype, choose the temperature and
   stocks to prefer or avoid. Shows the generations, each cross, the share wanted, the
   selection key, timings and stocks not in the collection. **Save as a line plan** makes it
   a transgenic line plan. Morgan: a `designScheme` tool, and **Explain this scheme** on a
   scheme.
3. **Gene data** (Fly room). `src/personal/flyroom/genes.ts`: FlyBase gene symbols and IDs
   from FlyBase's published file, and orthologs with DIOPT scores and disease annotations
   from the Alliance of Genome Resources API. The exact endpoints and files are checked
   first. Fetched through `ctx.web`, cached in `.benchwork` (disposable), refreshed monthly,
   the cache used when offline. Only symbols and IDs are sent. `findGenes(text)` finds the
   symbols in a page by the rules above. Morgan: an `orthologs` tool. Both sources are
   CC BY 4.0 and are credited in the widget.
4. **Genes widget.** Beside pages: the fly genes on the open page, each with its human
   orthologs (best first, score, best both ways), their diseases, and links to FlyBase and
   the Alliance. **Add to page** suggests one ortholog line under the gene's first mention.
5. **Flashcards with spaced repetition** (Study Arcade). An SM-2 style schedule for any set:
   after each card, again, hard, good or easy; review history in a file beside the set, so it
   syncs. A **Cards due today** widget opens a review. Then Morgan's **Make flashcards** on a
   page, a PDF, the Evidence Shelf and viva feedback: cards to tick, each linked to its
   source, into a chosen set.
6. **Viva simulator** (AI module). A **Viva practice** view: chapters and other sources,
   the examiner's manner, the length. One question at a time, follow-ups on weak answers, the
   chapters sent once and cached. Ends with a feedback page in the Morgan folder, whose weak
   points can become flashcards. Typed answers only until voice is decided.

Built in phase four step five:

- **Reviews in Study Arcade**, for any set, with or without Morgan. **Review due cards** goes
  through the cards due today, then up to 20 never seen. After each, **Again**, **Hard**,
  **Good** or **Easy** sets its next day (an SM-2 style schedule: a day, then three, then
  longer as the card is known); a card marked Again comes round once more at the end. A
  multiple-choice card counts as Good when right and Again when wrong. **Start practice**
  stays as it was and changes no schedule.
- Reviews are kept in `Name.reviews.json` beside `Name.quiz.yaml`, so they sync, and the set's
  own file is never changed by reviewing.
- **Cards due today**, a Home card, lists each set with cards due; **Review** opens Study
  Arcade on that set's review.
- **Make flashcards** with Morgan, on a page and in the PDF reader (and so on Evidence Shelf
  notes and viva feedback pages, which are pages). Up to 20 cards, each linked to its heading
  or PDF page; the person ticks which to keep. **Add as a new study set** names it after the
  source; **Add to a study set…** asks which. A set open in Study Arcade is changed there and
  saved, so edits not yet saved are kept.

Built in phase four step three:

- **Where the data comes from**, checked against the live services: the fly gene list is the
  Alliance's download of FlyBase genes (`GENE_TSV_FB.tsv.gz`, about 31,500 genes, 5 MB),
  read line by line as it arrives. FlyBase's own file server does not allow requests from
  inside the app, so its file is not used. Orthologs come from
  `/api/gene/{FBgn}/orthologs` (human ones kept, with methods agreeing out of those asked and
  best match each way), and diseases from `POST /api/disease?geneID={HGNC}` with the ID as
  the body. Both are on `www.alliancegenome.org` (and the download on
  `download.alliancegenome.org`), added to Fly room's manifest and the app's allowed sites.
- **Kept** in Fly room's storage (`genes.json`, `orthologs.json`), so the tablet gets them
  through sync, and fetched again after 30 days. Offline, the kept copy is used. Only gene
  IDs are sent.
- **Genes in a page** (`findGenes`): symbols as written, case and all; symbols under three
  letters and everyday words (`Tl`, `dl`, `for`, `w`) only in code or a link; genes inside
  constructs and alleles (`UAS-Myd88-RNAi`, `Myd88[c03881]`) count. Used by the Genes widget
  in step four.
- **Morgan's orthologs tool**: a gene's human orthologs, methods agreeing, best match both
  ways, diseases and how each is linked, with FlyBase and Alliance links and the source and
  licence named.

Built in phase four step four:

- **Genes**, a tab beside pages while Fly room is on (with or without Morgan). It lists the
  fly genes on the open page, by the rules in step three, in the order they first appear,
  with how many times each is written. Opening one shows its name, a FlyBase link, and its
  human orthologues: methods agreeing, best match both ways, an Alliance link, and its
  diseases, folded. The page is read again when it changes.
- **Add to page** shows the line first ("Human orthologue of Myd88: MYD88 (7 of 9 methods
  agree, best match both ways), linked to ... and 3 more."), and **Add** puts it as a new
  paragraph after the block where the gene is first written, with the orthologue linked to
  the Alliance. Nothing is written otherwise, and the same line is never added twice.
- The gene list is fetched the first time the tab shows, then kept. The tab names its
  sources and licence, and that only gene IDs are sent.
- UK spelling, "orthologue", in what people see.

Built in phase four step six:

- **Viva practice**, a tool in the sidebar while Morgan is on. Choose chapters and other
  sources (any pages and PDFs Morgan may read, up to 200,000 characters each and 500,000
  together), the examiner (supportive, typical or tough) and the length (5, 10 or 15 main
  questions).
- The chapters go once, with a cache mark, so every later turn reads them from the cache.
  Each examiner turn comes through an `ask_question` tool (what is said, main or follow-up,
  and where in the thesis it comes from), and the answer goes back as that tool's result. At
  most two follow-ups on a main question; after the last main question, the examiner may
  follow up once or stop.
- **Finish and get feedback** at any time, counting an answer typed but not sent. Feedback
  comes through a `give_feedback` tool and is written to `Morgan/<date> Viva practice.md`:
  overall, weak points, then each question and answer quoted exactly as they were, with what
  was strong, what was weak and what to reread, sources linked. With Study Arcade on, Make
  flashcards on that page turns weak points into cards.
- Spend is counted each turn and the monthly limit stops a viva from starting or going on. A
  failed turn keeps the question, so the answer can be sent again. Typed answers only until
  voice is decided.

## How it works

```
 Side panel (React, in the module)
        |
 Conversation loop  ---- model calls ---->  Anthropic Messages API (cloud)
        |                                    via ctx.ai (core), streamed
        | tool calls
        v
 Tools: vault search, read page, read PDF pages, list items, backlinks
        + actions offered by other modules (Fly Room, References, Protocol Runner, Tasks)
        |
        v
 Suggestions -> you accept -> ordinary app actions (create page, insert text, add task)
```

### Retrieval

Phase one needs no new index. The model finds what it needs through tools:

- `search(query, scope)`: the existing full-text index (SQLite FTS5 in
  `.benchwork/index.sqlite`), with titles, paths and matching snippets.
- `read(path, part?)`: a page as plain text, a record's fields, or a range of PDF pages.
- `related(path)`: backlinks, outgoing links and shared tags from the vault graph.
- `items(kind?)`: records of a kind, such as stocks or protocol runs.

The model searches, reads the best matches and answers, much as a person would. This keeps the
index disposable and rebuildable, as now.

Phase three may add meaning search (embeddings) to catch questions whose words differ from the
notes. Embeddings would live in a separate table in the same disposable index. That needs an
embedding provider and probably a SQLite vector extension, so it waits until phase one shows
whether keyword search plus the model's own searching is good enough.

### Tools from other modules

A new core extension point, **Assistant tools**, lets any module offer actions:

```ts
ctx.assistant.register({
  id: 'flyroom.findStock',
  title: 'Find fly stocks',
  description: 'Stocks whose name, genotype or location matches the words given.',
  input: { query: 'string' },
  run: async ({ query }) => findStocks(query),
  // Read-only tools run straight away. Tools that change files return a suggestion.
  changes: false,
});
```

The AI module lists the registered tools to the model. Tools that change files never run
directly: they return a suggestion, and the change happens when you accept it. With the AI
module off, registering is harmless and nothing is called.

Morgan's own changing tools, in the AI module and only while **Make changes when I ask** is on:
`edit_page` (replace text found once), `append_to_page`, `create_page`, `create_section`,
`rename_item`, `move_item` (through the core's `app.renameItem` and `app.moveItem`, which keep
links working), `recycle_item` (through `app.askToRecycle`, so the person confirms) and
`set_record_fields` (a record's fields, the old values kept for Undo). They run one at a time,
refuse private folders and BenchWork's own files, and each records how to undo it. Undoing an
edit puts back the earlier text only if the page has not changed since.

First tools to offer:

| Module          | Tools                                                                  |
| --------------- | ---------------------------------------------------------------------- |
| Core            | search, read, related, items, open page                                |
| Fly Room        | find stock, stocks due a flip, check genotype, check line plan         |
| References      | find reference, reference details, send to Evidence Shelf (suggestion) |
| Protocol Runner | current run and step, protocol steps                                   |
| Tasks           | open tasks, add task (suggestion)                                      |
| Meetings        | last meeting with a person, actions from a meeting                     |

Built in phase two step four:

| Module          | Tools (all read only)                                                 |
| --------------- | --------------------------------------------------------------------- |
| Fly room        | find stocks, stocks due a flip, crosses, work out a cross, line plans |
| References      | find references (with keys to cite), reference details                |
| Protocol Runner | runs, one run in full (each step's day, whether done, notes)          |

"Work out a cross" uses Fly room's own genetics with its markers and balancers, so Morgan
reports the same progeny, shares and deaths as the cross planner, rather than working them out
itself. Tasks and Meetings tools came in phase three step four.

### Morgan actions in other modules

Tools are invisible: Morgan uses them when answering. Modules can also offer visible options,
such as a "Summarise with Morgan" button, that appear only while Morgan is switched on.

```ts
ctx.assistant.action({
  id: 'references.summarise',
  label: 'Summarise this paper',
  where: 'reference', // a named place the module already shows, such as a toolbar or menu
  shows: (target) => target.path.endsWith('.pdf'),
  ask: (target) => ({
    question: 'Summarise this paper: aims, methods, main findings and limits.',
    attach: [{ kind: 'pdf', title: 'The paper', path: target.path }],
  }),
});

// Where the place is drawn:
<AssistantActions ctx={ctx} where="reference" target={{ path }} />;
```

An action that wants an answer it shows itself, such as cards for a mind map, adds
`answer: { describe, schema, use }`. Morgan is then given a `give_answer` tool with that JSON
Schema (strict, so the answer always fits it), and `use` receives the answer. Forcing a tool
call is not allowed on Opus 5.5, so Morgan is asked to use it, and reminded once if it writes
the answer as text instead.

Pictures (`kind: 'image'`, base64 PNG or JPEG, with the vault file they came from) and PDFs
(`kind: 'pdf'`, read from the vault when the question is sent) can go with any action's
question. Each one becomes a numbered source, so the answer can cite it. Nothing in a private
or hidden folder is sent.

How it works:

- Core keeps the list of actions and shows them only while the AI module is enabled. Modules
  never check whether Morgan is on and never import it, so each module works the same with or
  without it.
- The module places the actions with a small core component (`<AssistantActions where=…>`),
  which renders nothing while Morgan is off.
- Clicking an action opens the Morgan panel with the question filled in and the page or record
  attached, then sends it. You can edit the question first if you hold Shift.
- Switching Morgan off only hides the actions. No file is written or changed, by Morgan or by
  the module.
- An action that would change something still ends in a suggestion you accept, never a direct
  edit.
- Actions stay hidden until used, like other advanced features: at most one Morgan option per
  place, with the rest in a "Morgan" submenu.

First actions to offer:

| Module          | Where             | Actions                                                                              |
| --------------- | ----------------- | ------------------------------------------------------------------------------------ |
| Handwriting     | Ink page, lasso   | Make a lab note (suggestion)                                                         |
| References      | Reference details | Summarise this paper; What do my notes say about this?; Add to mind map (suggestion) |
| Fly Room        | Cross plan, stock | Check this cross plan; Which stocks do I need for this?                              |
| Protocol Runner | Run view          | What went differently last time I ran this?                                          |
| Mind maps       | Canvas menu       | Add a paper (suggestion); Suggest branches from my notes                             |
| Pages           | Page menu         | Turn these notes into a summary (suggestion)                                         |
| Meetings        | Meeting page      | Prepare for this meeting; Pull out the actions (suggestion)                          |

Built in phase two step four, besides handwriting and papers to maps: Summarise this paper and
What do my notes say about this? on the PDF reader (from References); Check this cross on a
cross and Which stocks do I need? on a line plan (Fly room); What went differently last time?
on a run (Protocol Runner); and Suggest branches from my notes on a map with one card chosen,
whose branches come back as suggested cards linking to their notes. Page and Meetings options
came in phase three.

#### Handwriting to lab note

A "Make a lab note" option on handwritten pages and ink blocks, shown only while Morgan is on.
It is the first Morgan action to build.

What Morgan is sent:

- **A picture of the ink.** The strokes are drawn to an image (PNG) on the device, so Morgan
  reads arrows, quick tables and crossings-out as well as words. This works on the PC too,
  where the device recogniser is not available.
- **The recognised text,** where the device recogniser has already read the strokes, as a
  second guide for hard words.
- **Context:** the date the ink was written, the page and its notebook. Morgan's usual tools
  check stock, reagent, protocol and people names against the vault.

What comes back is a suggestion, never a direct edit:

- A tidy note in the lab layout (Plan, Bench notes, Experiments, Tomorrow), from the Lab
  notebook's daily template when it is there.
- Stocks, protocols and people it recognises become links.
- Words it cannot read are marked for checking (for example `[unclear: "?ul"]`), never guessed.
- "Add to lab note" puts it into that day's daily page under Bench notes, creating the page
  from the template if needed. "Add as a new page" is the other choice.

What stays safe:

- The ink is never changed or deleted, and the lab note links back to the handwritten page.
- Recognised text is saved beside the strokes, as the ink rules say.
- Only the ink chosen is sent: the whole page, or a lasso selection.

Cost: one page of handwriting is about 1,500 image tokens plus the answer, a few cents on Opus.

Built in phase two step two:

- The Handwriting module offers the action. It shows on every drawing in a page, beside the
  delete button on hover (always on the tablet), and on the lasso's toolbar for chosen strokes.
- Core draws the strokes with `ctx.ink.picture`, the same way they show on a light page, so
  light ink from a dark page still shows. `ctx.ink.read` gives a drawing's strokes and text.
- The note's day is a daily page's own day, else the day in the drawing's file name (new
  drawings are named with it), else the file's time. File times come last, as syncing changes
  them.
- The suggestion shows in Morgan's panel, with words to check listed under it. "Add to lab
  note" adds each section under its heading on that day's page (`ctx.app.dayPage` and
  `appendToPage` with `under`), with a link back to the page the drawing is in.
- Highlighter strokes are left out of the picture: they mark, they are not writing.

#### Paper to mind map

"Add a paper…" on a mind map (choose a reference), or "Add to mind map…" on a reference
(choose a map). Shown only while Morgan is on.

What Morgan does:

1. **Reads the paper.** The PDF goes to the model as a document with citations on. It writes a
   short summary and picks the main findings (three to six), each with its page.
2. **Finds the figures.** Figures you have already boxed and labelled in the PDF reader come
   first. For the rest, Morgan is shown page images and suggests a box for each figure and its
   caption. Each figure is cropped to a PNG in the vault, beside the paper's other files, with
   its page and box recorded. The PDF itself is never changed.
3. **Reads the map.** It is sent the map's outline (cards and links, from the mind map
   module's outline) and says which card each finding and figure belongs under, or suggests a
   new branch when nothing fits.

Placing: Morgan only names the parent card. The mind map module works out each new card's
position beside its parent, clear of the cards already there, so the map stays tidy.

What you see is a suggestion:

- New cards appear faded on the map, with Accept all, accept one at a time, or Discard.
- A paper card (title and short summary) linking to the reference.
- A card for each finding, with a link to its page.
- Each figure as an image card beside the finding it supports, with its caption and a link to
  its page in the PDF.
- Accepting is one step: a single undo removes the whole addition.

Cost: a 20-page paper is roughly 25 to 30 cents on Opus, about half on Sonnet.

Built in phase two step three:

- The Mind maps module offers both actions: "Add a paper" on a canvas's toolbar (choose a PDF
  in the vault) and "Add to mind map" on the PDF reader's toolbar (choose a canvas). The
  reader is where references open their PDFs, so References needs nothing of its own.
- Core's `ctx.app.choose` shows the list, with a box to narrow it. An action whose `ask`
  returns null (the person cancelled) stops quietly.
- Morgan's answer is cards, not a placement: the outline it is given lists each card's id, and
  it names the card each finding goes under. The module lays the new cards out as tidy trees
  (`layOut`): each card's children in a column to its right, in order, with the card centred
  beside them, so arrows never cross. The trees under one existing card go in a block to its
  right, moved up or down to the nearest place clear of the cards already there. New
  branches hang from the paper card, so everything new stays together.
- The map zooms to the new cards when they arrive, and to any waiting suggestions when it
  opens.
- Morgan's panel shows a short line for an action's question (`brief`), such as 'Add "Drs
  reporter" to the map "Immunity"', with the full question folded under "What Morgan was
  asked". The panel keeps the newest question and what Morgan is doing in view.
- Suggested cards and arrows are saved in the map marked `suggested` (with the paper's name),
  so they wait, faded and dashed, until kept or removed: each card has keep and remove
  buttons, and a bar above the map has Keep all and Remove all. A map open in the editor
  takes them straight in and widens the view to show them.
- A suggested figure keeps where it is in the PDF (`figureFrom`: page and box) and is drawn
  from the page. Only when it is kept is it cut out and saved in `attachments/Figures`, as the
  PDF reader saves chosen figures, so removing a suggestion leaves no files behind. Figures
  already chosen in the PDF reader (in its `.annot.json` notes) are offered to Morgan and used
  as they are.
- Findings and figures link to their page with "Open PDF · p. N", and the paper card links to
  the PDF.

### Model and cost

- Default model: Claude Opus 5.5 (`claude-opus-5-5`), with adaptive thinking. Effort is set by
  the job: `low` for quick questions and lookups, `medium` for summaries, `high` for crossing
  checks, comparisons and drafting.
- A model choice in Settings lets you pick a cheaper model (Sonnet 5.5 or Haiku 5.5) for
  everyday questions.
- Prompt caching on the fixed instructions and tool list, so follow-up questions cost less.
- Refusal fallbacks switched on, so a declined request is retried on a fallback model.
- A running total of the month's spend in Settings, worked out from each reply's token counts.

### Keys and privacy

- You paste your own Anthropic API key in Settings. It is kept in each device's encrypted
  device storage (`ctx.deviceStorage`), never in the vault and never synced in plain text.
- The manifest lists `api.anthropic.com` as its only network host, so the module cannot reach
  anywhere else.
- Only what a question needs is sent: the question, the passages the tools found, and the
  current page when you ask about it. The whole vault is never uploaded.
- Private folders are never sent, by any route (checked after phase four):
  - The core asks the answering module `readable(path)` (its handler's `readable`), which
    Morgan answers from its settings. Modules use it as `ctx.assistant.readable`.
  - No option shows on a file Morgan may not read, and running one on it is refused before
    its question is built. Morgan registers only once its settings are read, so nothing shows
    before private folders are known.
  - Every module tool leaves out records and pages Morgan may not read (Tasks, Meeting
    Organiser, Protocol Runner, Fly room, References), and lists every file it draws on as a
    source. As a safety net, a tool answer whose sources include a private file is held back
    whole: "none of it was sent".
  - Options that put another file into the question check it too: Add to mind map from a
    PDF (the map), the last meeting in Prepare for this meeting, links on an outline, and
    the papers offered to choose for comparing or adding to a map.
- The key is kept per device (Windows' per-user encryption on the PC, the Android Keystore on
  the tablet), so each device needs it entered once. Settings, private folders and the
  month's spend live in `.benchwork/modules/ai/` and sync with the vault.
- Each answer lists the notes it cites, under the answer and in the saved page.

### Core additions needed

The AI module needs a little from the core, all through `@core/api`:

| Addition                 | Why                                                              |
| ------------------------ | ---------------------------------------------------------------- |
| `ctx.search`             | Modules cannot search the full-text index today                  |
| `ctx.web.fetch`          | A streaming `fetch` limited to the manifest's hosts, for the SDK |
| `ctx.assistant` registry | So modules can offer tools without importing each other          |

Built in phase one. The side panel needed no new slot: the assistant is a widget beside pages,
which already knows the open page. The app's content security policy also allows
`https://api.anthropic.com`.

Phase two step one added, as built:

| Addition                                                    | What it does                                                           |
| ----------------------------------------------------------- | ---------------------------------------------------------------------- |
| `ctx.assistant.action`, `actions`, `run`                    | Modules offer visible options; listed only while an assistant answers  |
| `ctx.assistant.handle`, `name`, `subscribe`                 | The AI module answers actions' questions; core shows its name in menus |
| `AssistantActions` component                                | One button, or a button and a menu; Shift to change the question first |
| `ctx.views.showWidget`                                      | Opens a module's own widget tab, and the side panel it is in           |
| Attachments and structured answers in `ctx.assistant` types | Pictures, PDFs, and `answer: { describe, schema, use }`                |

The core never names the AI module: actions show while any module handles them, and the
menu uses the name that module gives ("Morgan").

### Dependencies

- `@anthropic-ai/sdk` 1.8.0, pinned (approved 28 Nov 2026): the official SDK, given the
  module's own `fetch` so the manifest's network rule still applies. It is loaded the first
  time a question is asked. Version 1 sends the API key as a bearer token.
- Later, for meaning search only: an embeddings provider and a SQLite vector extension.

## Phases

1. **Ask my vault, with sources.** Core: `ctx.search`, streaming requests, the assistant
   registry, private folders. Module: settings (key, model, private folders), the side panel,
   the conversation loop, core tools, source chips.
2. **Reading and bench.** PDF summary, methods and claims to the Evidence Shelf, compare
   papers. Fly Room tools: find stock, flips due, check genotype, check line plan. Protocol
   Runner tools. Morgan actions in other modules, starting with handwriting to lab note and
   paper to mind map, then References, Fly Room and Protocol Runner.
3. **Writing and planning.** Draft from notes with library citations, citation check, outline
   from a mind map, meeting prep, action items to Tasks, weekly summary.
4. **Biology-aware.** Ortholog annotation, cross scheme designer (both in Fly room, working
   without Morgan), viva flashcards with spaced repetition in Study Arcade, and the viva
   simulator.
5. **Meaning search**, if phase one shows keyword search misses too much.

Each phase ships with Vitest tests using a fake model (no network in tests), and a Playwright
test for the panel: ask a question, see source chips, open a source, accept a suggestion.

## Open questions

- **Voice:** asking by voice on the tablet at the bench, or typing only?
- **Phone:** should the label app on the phone get a small "ask" box too, or stay as it is?
- **Gene data:** the Alliance of Genome Resources API for orthologs and diseases, or DIOPT's
  own service? The Alliance is suggested: one source, no key, disease data included.
- **Viva voice:** spoken answers in the viva simulator depend on the voice question above.
