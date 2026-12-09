import { useRef, useState, type ReactNode } from 'react';
import type { ModuleContext } from '@core/api';
import { CHROMOSOMES, formatPair, parseGenotype } from './genetics';
import { GenotypeView } from './GenotypeView';
import { STOCK_ROLES, STOCK_STATUSES, stocksFromCsv, type Stock, type StockRole } from './records';
import {
  describe,
  type Description,
  flybaseReport,
  flybaseSearch,
  parseTags,
  referenceLink,
  stockCentreLink,
  stockCentrePage,
  type CentreLink,
} from './links';
import { addDays } from './schedule';
import { exportName, stocksPdf, stockTable, stocksWorkbook } from './stockExport';
import {
  emptyFilter,
  filtering,
  filterStocks,
  STOCK_KINDS,
  type StockFilter,
  type StockKind,
} from './stockFilter';
import { makeStockLabel, makeStockLabels } from './stockLabel';
import { today, useFly, type FlyStore } from './store';

/** Where exported stock lists are saved, beside the stocks. */
const REPORT_FOLDER = 'Fly room/Reports';

/** A date as people read it. */
export function dayLabel(day: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  return new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** When a stock is next due to be flipped; null if it is not flipped. */
export function nextFlip(stock: Stock): string | null {
  if (stock.flipEvery === null) return null;
  return stock.lastFlipped === '' ? today() : addDays(stock.lastFlipped, stock.flipEvery);
}

/** A text box that saves when it loses focus or Enter is pressed. */
function Saved({
  label,
  value,
  onSave,
  type = 'text',
  hint,
  long = false,
}: {
  label: string;
  value: string;
  onSave: (value: string) => void;
  type?: 'text' | 'date' | 'number';
  hint?: string;
  long?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const [shown, setShown] = useState(value);
  // A new value from outside (another device, another field) replaces the draft.
  if (value !== shown) {
    setShown(value);
    setDraft(value);
  }
  const commit = () => {
    if (draft.trim() !== value) onSave(draft.trim());
  };
  const props = {
    'aria-label': label,
    placeholder: hint,
    value: draft,
    onBlur: commit,
  };
  return (
    <label className="fly-field">
      <span className="label">{label}</span>
      {long ? (
        <textarea
          {...props}
          rows={3}
          onChange={(e) => {
            setDraft(e.target.value);
          }}
        />
      ) : (
        <input
          {...props}
          type={type}
          onChange={(e) => {
            setDraft(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
          }}
        />
      )}
    </label>
  );
}

/** Web addresses in text become links; the rest stays as written. */
function Linked({ text, open }: { text: string; open: (url: string) => void }) {
  const parts = text.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)])/);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <a
            key={i}
            href={part}
            onClick={(e) => {
              e.preventDefault();
              open(part);
            }}
          >
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** A stock as a card to read: only what has been filled in, with its links. */
function StockCard({
  stock,
  about,
  report,
  centre,
  page,
  next,
  open,
  onFlipped,
}: {
  stock: Stock;
  about: Description;
  report: string | null;
  /** Its FlyBase stock report, worked out from a Bloomington number. */
  centre: string | null;
  /** The stock centre's own page, such as Bloomington's or VDRC's. */
  page: CentreLink | null;
  next: string | null;
  open: (url: string) => void;
  onFlipped: () => void;
}) {
  const paper = referenceLink(stock.reference);
  const link = (url: string, label: string) => (
    <a
      href={url}
      onClick={(e) => {
        e.preventDefault();
        open(url);
      }}
    >
      {label}
    </a>
  );
  const carried = about.carries.filter((c) => c.alleles.length > 0 || c.balancers.length > 0);
  const rows: [string, ReactNode][] = [];
  const add = (label: string, value: ReactNode, filled: boolean) => {
    if (filled) rows.push([label, value]);
  };
  add('Source', stock.source, stock.source !== '');
  add(
    'Stock number',
    page !== null ? link(page.url, `${page.centre} ${stock.number}`) : stock.number,
    stock.number !== '',
  );
  add(
    'FlyBase',
    report !== null
      ? link(report, stock.flybase)
      : centre !== null
        ? link(centre, `FBst${stock.number.replace(/^#/, '').padStart(7, '0')}`)
        : stock.flybase,
    stock.flybase !== '' || centre !== null,
  );
  add(
    'Carries',
    <span className="fly-card-carries">
      {carried.map((c) => (
        <span key={c.chromosome}>
          <span className="label">{c.chromosome === 'X' ? 'X' : `Chr ${c.chromosome}`}</span>{' '}
          {c.alleles.map((a, i) => (
            <span key={a}>
              {i > 0 && ', '}
              {link(flybaseSearch(a), a)}
            </span>
          ))}
          {c.balancers.length > 0 && (
            <span className="fly-balancer" title="Balancer">
              {' '}
              {c.balancers.join(', ')}
            </span>
          )}
        </span>
      ))}
    </span>,
    carried.length > 0,
  );
  add('Markers', about.markers.join(', '), about.markers.length > 0);
  add('Transgenes show', stock.marks.join(', '), stock.marks.length > 0);
  add('What it is for', stock.role, stock.role !== 'Other');
  add('Pathway', stock.pathway.join(', '), stock.pathway.length > 0);
  add('Induction', stock.induction, stock.induction !== '');
  add('Readout', stock.readout, stock.readout !== '');
  add('Also known as', stock.aka.join(', '), stock.aka.length > 0);
  add('Status', stock.status, true);
  add(
    'Quarantine until',
    dayLabel(stock.quarantineUntil),
    stock.status === 'Quarantine' && stock.quarantineUntil !== '',
  );
  add('Vials', String(stock.vials), stock.vials !== null);
  add('Where it is', stock.location, stock.location !== '');
  add('Tags', stock.tags.join(', '), stock.tags.length > 0);
  add('Established', dayLabel(stock.established), stock.established !== '');
  add('Checked against the vials', dayLabel(stock.checked), stock.checked !== '');
  add(
    'Taken on trust',
    <span className="fly-assumed">{stock.assumed.join(', ')}</span>,
    stock.assumed.length > 0,
  );
  add('Lethal in two copies', stock.lethal.join('; '), stock.lethal.length > 0);
  add('Transgenes show', stock.marks.join(', '), stock.marks.length > 0);
  add(
    'Flipping',
    `Every ${String(stock.flipEvery)} days${stock.lastFlipped !== '' ? `, last ${dayLabel(stock.lastFlipped)}` : ''}`,
    stock.flipEvery !== null,
  );
  add(
    'Reference',
    paper !== null ? link(paper, stock.reference) : stock.reference,
    stock.reference !== '',
  );
  add('Label code', stock.code, stock.code !== '');
  return (
    <div className="fly-card fly-stock-card" aria-label="Stock details">
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {next !== null && (
        <p className="flip-line">
          Next flip {dayLabel(next)}{' '}
          <button type="button" className="quiet" onClick={onFlipped}>
            Flipped today
          </button>
        </p>
      )}
      {stock.notes !== '' && (
        <p className="fly-card-notes">
          <Linked text={stock.notes} open={open} />
        </p>
      )}
    </div>
  );
}

/** Editing one stock: its genotype chromosome by chromosome, and the rest. */
export function StockEditor({
  ctx,
  store,
  stock,
  onPlan,
  onDeleted,
}: {
  ctx: ModuleContext;
  store: FlyStore;
  stock: Stock;
  onPlan: (stock: Stock, as: 'mother' | 'father') => void;
  onDeleted: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const pairs = parseGenotype(stock.genotype);
  const save = (key: string, value: unknown) =>
    void store.update(stock.path, { [key]: value === '' ? null : value });
  const saveChromosome = (i: number, text: string) => {
    const parts = pairs.map(formatPair);
    parts[i] = text === '' ? '+' : text;
    save('genotype', parts.join(' ; '));
  };
  const next = nextFlip(stock);
  const { settings } = useFly(store);
  const about = describe(pairs, settings.markers);
  const centre = stockCentreLink(stock.source, stock.number);
  const page = stockCentrePage(stock.source, stock.number);
  const report = flybaseReport(stock.flybase);
  const open = (url: string) => void ctx.web.open(url);

  return (
    <section className="fly-editor" aria-label={`Stock ${stock.name}`}>
      <div className="fly-editor-head">
        <h3>{stock.name}</h3>
        <GenotypeView genotype={stock.genotype} />
        <span className="fly-spacer" />
        <button
          type="button"
          className="quiet"
          onClick={() => {
            onPlan(stock, 'mother');
          }}
        >
          Cross as virgins
        </button>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            onPlan(stock, 'father');
          }}
        >
          Cross as males
        </button>
        <button
          type="button"
          className="quiet"
          title="Makes a label template for this stock and opens it in Label Studio"
          onClick={() => {
            setProblem(null);
            void makeStockLabel(ctx, store, stock).catch((err: unknown) => {
              setProblem(err instanceof Error ? err.message : String(err));
            });
          }}
        >
          Make label
        </button>
        <button type="button" className="quiet" onClick={() => void ctx.app.open(stock.path)}>
          Open file
        </button>
        <button
          type="button"
          aria-pressed={editing}
          onClick={() => {
            setEditing(!editing);
          }}
        >
          {editing ? 'Done' : 'Edit'}
        </button>
        <button
          type="button"
          className="quiet danger"
          onClick={() => {
            setProblem(null);
            void store
              .deleteStock(stock)
              .then((gone) => {
                if (gone) onDeleted();
              })
              .catch((err: unknown) => {
                setProblem(err instanceof Error ? err.message : String(err));
              });
          }}
        >
          Delete stock
        </button>
      </div>
      {problem !== null && (
        <p role="alert" className="hint">
          {problem}
        </p>
      )}
      {!editing && (
        <StockCard
          stock={stock}
          about={about}
          report={report}
          centre={centre}
          page={page}
          next={next}
          open={open}
          onFlipped={() => {
            save('lastFlipped', today());
          }}
        />
      )}
      {editing && (
        <>
          <p className="hint">
            A slash separates a chromosome&apos;s two copies, as in Sco/CyO; one entry means both
            are the same.
          </p>
          <div className="fly-chromosomes">
            {CHROMOSOMES.map((c, i) => (
              <Saved
                key={c}
                label={c === 'X' ? 'X chromosome' : `Chromosome ${c}`}
                value={formatPair(pairs[i] ?? ['+', '+'])}
                onSave={(v) => {
                  saveChromosome(i, v);
                }}
              />
            ))}
          </div>
          <div className="fly-carries" aria-label="What it carries">
            {about.carries
              .filter((c) => c.alleles.length > 0 || c.balancers.length > 0)
              .map((c) => (
                <div key={c.chromosome} className="fly-carry">
                  <span className="label">
                    {c.chromosome === 'X' ? 'X' : `Chr ${c.chromosome}`}
                  </span>
                  {c.alleles.map((a) => (
                    <button
                      key={a}
                      type="button"
                      className="fly-allele"
                      title={`Search FlyBase for ${a}`}
                      onClick={() => {
                        open(flybaseSearch(a));
                      }}
                    >
                      {a}
                    </button>
                  ))}
                  {c.balancers.map((b) => (
                    <span key={b} className="fly-balancer" title="Balancer">
                      {b}
                    </span>
                  ))}
                </div>
              ))}
            <div className="fly-carry">
              <span className="label">Markers</span>
              <span>{about.markers.length > 0 ? about.markers.join(', ') : 'None'}</span>
            </div>
            {(report !== null || centre !== null) && (
              <div className="fly-links">
                {report !== null && (
                  <button
                    type="button"
                    className="quiet"
                    onClick={() => {
                      open(report);
                    }}
                  >
                    FlyBase page
                  </button>
                )}
                {centre !== null && centre !== report && (
                  <button
                    type="button"
                    className="quiet"
                    onClick={() => {
                      open(centre);
                    }}
                  >
                    Bloomington {stock.number} on FlyBase
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="fly-fields">
            <Saved
              label="Source"
              value={stock.source}
              hint="Bloomington"
              onSave={(v) => {
                save('source', v);
              }}
            />
            <Saved
              label="Stock number"
              value={stock.number}
              hint="5905"
              onSave={(v) => {
                save('number', v);
              }}
            />
            <Saved
              label="FlyBase ID"
              value={stock.flybase}
              hint="FBst0093769"
              onSave={(v) => {
                save('flybase', v);
              }}
            />
            <Saved
              label="Reference"
              value={stock.reference}
              hint="Smith et al. 2024, or 10.1038/s41586-024-00001-2"
              onSave={(v) => {
                save('reference', v);
              }}
            />
            <label className="fly-field">
              <span className="label">What it is for</span>
              <select
                aria-label="What it is for"
                value={stock.role}
                onChange={(e) => {
                  save('role', e.target.value);
                }}
              >
                {STOCK_ROLES.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            <Saved
              label="Transgenes show"
              value={stock.marks.join(', ')}
              hint="w+mC"
              onSave={(v) => {
                const marks = parseTags(v);
                save('marks', marks.length === 0 ? '' : marks);
              }}
            />
            <Saved
              label="Pathway"
              value={stock.pathway.join(', ')}
              hint="Imd"
              onSave={(v) => {
                const pathway = parseTags(v);
                save('pathway', pathway.length === 0 ? '' : pathway);
              }}
            />
            <Saved
              label="Induction"
              value={stock.induction}
              hint="RU486 200 µg/mL, 24 h"
              onSave={(v) => {
                save('induction', v);
              }}
            />
            <Saved
              label="Readout"
              value={stock.readout}
              hint="Systemic GFP"
              onSave={(v) => {
                save('readout', v);
              }}
            />
            <Saved
              label="Also known as"
              value={stock.aka.join(', ')}
              hint="ElavGS, elav-GS"
              onSave={(v) => {
                const aka = parseTags(v);
                save('aka', aka.length === 0 ? '' : aka);
              }}
            />
            <Saved
              label="Taken on trust"
              value={stock.assumed.join('; ')}
              hint="chromosome"
              onSave={(v) => {
                const assumed = parseTags(v);
                save('assumed', assumed.length === 0 ? '' : assumed);
              }}
            />
            <Saved
              label="Tags"
              value={stock.tags.join(', ')}
              hint="Immunity, GeneSwitch"
              onSave={(v) => {
                const tags = parseTags(v);
                save('tags', tags.length === 0 ? '' : tags);
              }}
            />
            <Saved
              label="Where it is"
              value={stock.location}
              hint="25 °C rack B"
              onSave={(v) => {
                save('location', v);
              }}
            />
            <label className="fly-field">
              <span className="label">Status</span>
              <select
                aria-label="Status"
                value={stock.status}
                onChange={(e) => {
                  save('status', e.target.value);
                }}
              >
                {STOCK_STATUSES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <Saved
              label="Vials"
              type="number"
              value={stock.vials === null ? '' : String(stock.vials)}
              hint="3"
              onSave={(v) => {
                save('vials', v === '' ? '' : Number(v));
              }}
            />
            <Saved
              label="Established"
              type="date"
              value={stock.established}
              onSave={(v) => {
                save('established', v);
              }}
            />
            {stock.status === 'Quarantine' && (
              <Saved
                label="Quarantine until"
                type="date"
                value={stock.quarantineUntil}
                onSave={(v) => {
                  save('quarantineUntil', v);
                }}
              />
            )}
            <Saved
              label="Checked against the vials"
              type="date"
              value={stock.checked}
              onSave={(v) => {
                save('checked', v);
              }}
            />
            <Saved
              label="Lethal in two copies"
              value={stock.lethal.join('; ')}
              hint="Myd88[KO]; l(2)x"
              onSave={(v) => {
                save(
                  'lethal',
                  v === ''
                    ? ''
                    : v
                        .split(/[;,]/)
                        .map((x) => x.trim())
                        .filter(Boolean),
                );
              }}
            />
            <Saved
              label="Transgenes show"
              value={stock.marks.join('; ')}
              hint="w+mC"
              onSave={(v) => {
                save(
                  'marks',
                  v === ''
                    ? ''
                    : v
                        .split(/[;,]/)
                        .map((x) => x.trim())
                        .filter(Boolean),
                );
              }}
            />
            <Saved
              label="Flip every (days)"
              type="number"
              value={stock.flipEvery === null ? '' : String(stock.flipEvery)}
              hint="14"
              onSave={(v) => {
                save('flipEvery', v === '' ? '' : Number(v));
              }}
            />
            <Saved
              label="Last flipped"
              type="date"
              value={stock.lastFlipped}
              onSave={(v) => {
                save('lastFlipped', v);
              }}
            />
          </div>
          <p className="flip-line">
            {next !== null && <>Next flip {dayLabel(next)} </>}
            {next !== null && (
              <button
                type="button"
                className="quiet"
                onClick={() => {
                  save('lastFlipped', today());
                }}
              >
                Flipped today
              </button>
            )}{' '}
            <button
              type="button"
              className="quiet"
              onClick={() => {
                save('checked', today());
              }}
            >
              Checked against the vials today
            </button>
          </p>
          <Saved
            label="Notes"
            long
            value={stock.notes}
            onSave={(v) => {
              save('notes', v);
            }}
          />
        </>
      )}
    </section>
  );
}

/** Stocks from a CSV file, such as an export from another stock list. */
function ImportButton({ store }: { store: FlyStore }) {
  const input = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState<string | null>(null);
  return (
    <>
      <button type="button" className="quiet" onClick={() => input.current?.click()}>
        Import CSV
      </button>
      <input
        ref={input}
        type="file"
        accept=".csv,text/csv"
        hidden
        aria-label="CSV file of stocks"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          void file.text().then(async (text) => {
            const found = stocksFromCsv(text);
            if (found.length === 0) {
              setNote('No stocks found in that file. It needs a Name or Genotype column.');
              return;
            }
            const { added, skipped } = await store.importStocks(found);
            setNote(
              `${String(added)} stocks added${skipped > 0 ? `, ${String(skipped)} already here and left as they were` : ''}.`,
            );
          });
        }}
      />
      {note !== null && (
        <p className="hint fly-note" role="status">
          {note}
        </p>
      )}
    </>
  );
}

/** The stock list: search, status filter, and one stock open for editing. */
export function StocksTab({
  ctx,
  store,
  labelCode = null,
  onPlan,
}: {
  ctx: ModuleContext;
  store: FlyStore;
  /** A code from a scanned label: the stock with it opens. */
  labelCode?: string | null;
  onPlan: (stock: Stock, as: 'mother' | 'father') => void;
}) {
  const { stocks, loaded } = useFly(store);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('All');
  const scanned = labelCode ? (stocks.find((s) => s.code === labelCode) ?? null) : null;
  const [open, setOpen] = useState<string | null>(null);
  const [followed, setFollowed] = useState(false);
  // Open the scanned stock once the stocks have been read.
  if (scanned && !followed) {
    setFollowed(true);
    setOpen(scanned.path);
  }
  const [kinds, setKinds] = useState<StockKind[]>([]);
  const [roles, setRoles] = useState<StockRole[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [archiveOpen, setArchiveOpen] = useState(false);
  /** Stocks ticked for a sheet of vial labels, by path. */
  const [picked, setPicked] = useState<string[]>([]);
  const [labelProblem, setLabelProblem] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  /** The last list exported, by vault path. */
  const [saved, setSaved] = useState<string | null>(null);
  const allTags = [...new Set(stocks.flatMap((s) => s.tags))].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' }),
  );
  const allRoles = STOCK_ROLES.filter((r) =>
    stocks.some((s) => s.role === r && s.role !== 'Other'),
  );
  const filter: StockFilter = { query, status, kinds, roles, tags };
  const shown = filterStocks(stocks, filter);
  const archived = filterStocks(stocks, filter, { archived: true });
  const narrowed = filtering(filter);
  const current = stocks.find((s) => s.path === open) ?? null;

  /** Saves what the list is showing beside the stocks. */
  const exportList = async (as: 'xlsx' | 'pdf') => {
    setLabelProblem(null);
    setSaved(null);
    setExporting(true);
    try {
      const day = today();
      const table = stockTable(shown);
      const title = narrowed ? 'Fly stocks (filtered)' : 'Fly stocks';
      const bytes =
        as === 'xlsx' ? await stocksWorkbook(table) : await stocksPdf(table, title, day);
      await ctx.vault.ensureDir(REPORT_FOLDER);
      const name = await ctx.vault.freeName(REPORT_FOLDER, exportName(title, day), `.${as}`);
      await ctx.vault.writeBytes(`${REPORT_FOLDER}/${name}`, bytes);
      setSaved(`${REPORT_FOLDER}/${name}`);
    } catch (err) {
      setLabelProblem(err instanceof Error ? err.message : 'Could not make that file. Try again.');
    } finally {
      setExporting(false);
    }
  };

  const create = async () => {
    const name = await ctx.app.askText({ title: 'New stock', label: 'Name' });
    if (name === null || name.trim() === '') return;
    const path = await store.createStock(name.trim(), {
      genotype: '+ ; + ; + ; +',
      status: 'Healthy',
      established: today(),
    });
    setOpen(path);
  };

  if (!loaded) return <p className="hint">Reading…</p>;
  const toggle = <T,>(list: T[], item: T, set: (next: T[]) => void) => {
    set(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  };
  const rows = (list: Stock[], label: string) => (
    <StockRows
      label={label}
      stocks={list}
      store={store}
      open={open}
      picked={picked}
      onOpen={(path) => {
        setOpen(path === open ? null : path);
      }}
      onPick={setPicked}
    />
  );
  return (
    <section aria-label="Stocks">
      <div className="fly-bar">
        <input
          type="search"
          aria-label="Find stocks"
          placeholder="Find stocks, genotypes, sources"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
          }}
        />
        <select
          aria-label="Show"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
          }}
        >
          <option>All</option>
          {STOCK_STATUSES.filter((s) => s !== 'Dead').map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <button type="button" onClick={() => void create()}>
          New stock
        </button>
        <ImportButton store={store} />
        <span className="fly-export" role="group" aria-label="Export the list">
          <button
            type="button"
            className="quiet"
            disabled={exporting || shown.length === 0}
            title="Saves the stocks shown as an Excel file in Fly room/Reports"
            onClick={() => void exportList('xlsx')}
          >
            Export Excel
          </button>
          <button
            type="button"
            className="quiet"
            disabled={exporting || shown.length === 0}
            title="Saves the stocks shown as a PDF in Fly room/Reports"
            onClick={() => void exportList('pdf')}
          >
            Export PDF
          </button>
        </span>
      </div>
      {picked.length > 0 && (
        <div className="fly-bar fly-picked" role="group" aria-label="Stocks picked for labels">
          <span>
            {picked.length} {picked.length === 1 ? 'stock' : 'stocks'} picked
          </span>
          <button
            type="button"
            onClick={() => {
              setLabelProblem(null);
              const chosen = stocks.filter((s) => picked.includes(s.path));
              void makeStockLabels(ctx, store, chosen).catch((err: unknown) => {
                setLabelProblem(err instanceof Error ? err.message : String(err));
              });
            }}
          >
            Make labels
          </button>
          <button
            type="button"
            className="quiet"
            onClick={() => {
              setPicked([]);
            }}
          >
            Clear
          </button>
        </div>
      )}
      {saved !== null && (
        <p className="hint fly-saved" role="status">
          Saved to {saved}.{' '}
          <button
            type="button"
            className="quiet"
            onClick={() =>
              void ctx.app.open(saved, {
                returnTo: { id: 'flyroom.view', label: 'Fly room', param: 'stocks' },
              })
            }
          >
            Open
          </button>
        </p>
      )}
      {labelProblem !== null && (
        <p className="notice" role="alert">
          {labelProblem}
        </p>
      )}
      <div className="fly-filters">
        <div className="fly-tags" role="group" aria-label="Show stocks that are">
          {STOCK_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              className="fly-tag-filter"
              aria-pressed={kinds.includes(k)}
              onClick={() => {
                toggle(kinds, k, setKinds);
              }}
            >
              {k}
            </button>
          ))}
        </div>
        {allRoles.length > 0 && (
          <div className="fly-tags" role="group" aria-label="Show stocks kept as">
            {allRoles.map((r) => (
              <button
                key={r}
                type="button"
                className="fly-tag-filter"
                aria-pressed={roles.includes(r)}
                onClick={() => {
                  toggle(roles, r, setRoles);
                }}
              >
                {r}
              </button>
            ))}
          </div>
        )}
        {allTags.length > 0 && (
          <div className="fly-tags" role="group" aria-label="Show stocks tagged">
            {allTags.map((t) => (
              <button
                key={t}
                type="button"
                className="fly-tag-filter"
                aria-pressed={tags.includes(t)}
                onClick={() => {
                  toggle(tags, t, setTags);
                }}
              >
                {t}
              </button>
            ))}
          </div>
        )}
        {narrowed && (
          <button
            type="button"
            className="quiet fly-clear-filters"
            onClick={() => {
              const none = emptyFilter();
              setQuery(none.query);
              setStatus(none.status);
              setKinds(none.kinds);
              setRoles(none.roles);
              setTags(none.tags);
            }}
          >
            Show all
          </button>
        )}
      </div>
      {labelCode && !scanned && (
        <p role="status" className="hint">
          No stock has the label code {labelCode}. It may be in another vault.
        </p>
      )}
      {current && (
        <StockEditor
          key={current.path}
          ctx={ctx}
          store={store}
          stock={current}
          onPlan={onPlan}
          onDeleted={() => {
            setOpen(null);
          }}
        />
      )}
      {shown.length === 0 ? (
        <p className="hint">
          {stocks.length === 0 ? 'No stocks yet. Add one, or import a CSV.' : 'Nothing matches.'}
        </p>
      ) : (
        <>
          {narrowed && (
            <p className="hint fly-count" role="status">
              {shown.length} of {stocks.length - stocks.filter((s) => s.status === 'Dead').length}{' '}
              stocks
            </p>
          )}
          {rows(shown, 'Stocks')}
        </>
      )}
      {stocks.some((s) => s.status === 'Dead') && (
        <section className="fly-archive" aria-label="Archive">
          <button
            type="button"
            className="quiet fly-archive-toggle"
            aria-expanded={archiveOpen}
            onClick={() => {
              setArchiveOpen(!archiveOpen);
            }}
          >
            Archive ({archived.length})
          </button>
          {archiveOpen && (
            <>
              <p className="hint">
                Stocks marked Dead. Their files are kept; set a status to bring one back.
              </p>
              {archived.length === 0 ? (
                <p className="hint">Nothing in the archive matches.</p>
              ) : (
                rows(archived, 'Archived stocks')
              )}
            </>
          )}
        </section>
      )}
    </section>
  );
}

/** A table of stocks: pick for labels, open, and change status in place. */
function StockRows({
  label,
  stocks,
  store,
  open,
  picked,
  onOpen,
  onPick,
}: {
  label: string;
  stocks: Stock[];
  store: FlyStore;
  open: string | null;
  picked: string[];
  onOpen: (path: string) => void;
  onPick: (paths: string[]) => void;
}) {
  return (
    <div className="fly-scroll">
      <table className="fly-table" aria-label={label}>
        <thead>
          <tr>
            <th>
              <span className="sr-only">Pick for labels</span>
            </th>
            <th>Name</th>
            <th>Genotype</th>
            <th>Source</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {stocks.map((s) => (
            <tr key={s.path} aria-selected={s.path === open}>
              <td>
                <input
                  type="checkbox"
                  aria-label={`Pick ${s.name} for labels`}
                  checked={picked.includes(s.path)}
                  onChange={(e) => {
                    onPick(
                      e.target.checked ? [...picked, s.path] : picked.filter((p) => p !== s.path),
                    );
                  }}
                />
              </td>
              <td>
                <button
                  type="button"
                  className="fly-name"
                  aria-expanded={s.path === open}
                  onClick={() => {
                    onOpen(s.path);
                  }}
                >
                  {s.name}
                </button>
                {s.tags.length > 0 && <span className="fly-row-tags">{s.tags.join(', ')}</span>}
              </td>
              <td>
                <GenotypeView genotype={s.genotype} compact />
              </td>
              <td>
                {s.source}
                {s.number !== '' && <span className="hint"> {s.number}</span>}
              </td>
              <td>
                <select
                  className={`fly-status ${s.status.toLowerCase()}`}
                  aria-label={`Status of ${s.name}`}
                  value={s.status}
                  onChange={(e) => void store.update(s.path, { status: e.target.value })}
                >
                  {STOCK_STATUSES.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
