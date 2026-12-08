import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Plus,
  Printer,
  Save,
  Upload,
  Download,
  Trash2,
  Copy,
  ArrowUp,
  ArrowDown,
  Bluetooth,
  Type,
  CalendarDays,
  ImagePlus,
  SlidersHorizontal,
  Undo2,
  Check,
} from 'lucide-react';
import {
  feedSize,
  labelBatches,
  labelText,
  newLabelDesign,
  copyLabelDesign,
  newLabelOnPaper,
  newLabelElement,
  labelFolder,
  mmToPoints,
  pointsToMm,
  POINT_SIZES,
  type LabelDesign,
  type LabelElement,
  type LabelKind,
  type LabelRow,
} from './model';
import { qrSizeWarning } from './qr';
import { LABEL_DPI, renderFeed, renderLabel } from './render';
import { labelFonts } from './fontOptions';
import { labImages, LabImage, labImagePng } from './labImages';
import { LabelPrinter } from './printer';
import { LabelLibrary } from './LabelLibrary';
import { labelPack, unpackLabels, LABEL_PACK_LIMIT } from './transfer';
import { exportLabelFile } from '../platform/labelFiles';
import { usePrinterConnection } from './usePrinterConnection';
import type { LabelBluetoothDevice, LabelBluetoothTransport } from '../platform/labelBluetooth';
import type { LabelWorkspace } from './workspace';
import './labels.css';
export interface LabelStudioProps {
  workspace: LabelWorkspace;
  transport: LabelBluetoothTransport | null;
  standalone?: boolean;
  /** A saved design to open at, by id, such as one Fly room has just made. */
  open?: string | null;
}
const BLEED = 2;
const today = () => new Date().toLocaleDateString('en-GB');
const seed = (): LabelRow => ({ name: 'Sample name', id: 'SAMPLE-001', date: today() });
const kinds: readonly LabelKind[] = ['text', 'qr', 'barcode', 'image', 'box', 'line'];
const kindName = (kind: LabelKind) =>
  ({ text: 'Text', qr: 'QR code', barcode: 'Barcode', image: 'Image', box: 'Box', line: 'Line' })[
    kind
  ];
function errorText(err: unknown) {
  return err instanceof Error ? err.message : String(err);
}
export function LabelStudio({
  workspace,
  transport,
  standalone = false,
  open = null,
}: LabelStudioProps) {
  const [design, setDesign] = useState(newLabelDesign);
  const [selected, setSelected] = useState<string | null>(null);
  const [templates, setTemplates] = useState<LabelDesign[]>([]);
  const [row, setRow] = useState<LabelRow>(seed);
  const [rows, setRows] = useState<LabelRow[]>([]);
  const [records, setRecords] = useState<LabelRow[]>([]);
  const [copies, setCopies] = useState(2);
  const [start, setStart] = useState(1);
  const [preview, setPreview] = useState('');
  const [artwork, setArtwork] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [devices, setDevices] = useState<LabelBluetoothDevice[]>([]);
  const [device, setDevice] = useState('');
  const [tab, setTab] = useState<'design' | 'library' | 'batch' | 'printer'>('design');
  const [folders, setFolders] = useState<string[]>([]);
  const [keepAlignment, setKeepAlignment] = useState(true);
  const [showProperties, setShowProperties] = useState(!standalone);
  const [removed, setRemoved] = useState<{
    designId: string;
    element: LabelElement;
    index: number;
  } | null>(null);
  const contentInput = useRef<HTMLTextAreaElement>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [progress, setProgress] = useState('');
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [copyName, setCopyName] = useState('');
  const [copyFolder, setCopyFolder] = useState('');
  const [imageGalleryOpen, setImageGalleryOpen] = useState(false);
  const [imageSearch, setImageSearch] = useState('');
  const saveAsDialog = useRef<HTMLDialogElement>(null);
  const imageDialog = useRef<HTMLDialogElement>(null);
  const [dataIndex, setDataIndex] = useState(0);
  const printer = useMemo(() => new LabelPrinter(transport), [transport]);
  const connection = usePrinterConnection(printer, transport !== null, busy);
  const { connected, connecting, name: printerName } = connection;
  const dialog = useRef<HTMLDialogElement>(null);
  const drag = useRef<{
    id: string;
    x: number;
    y: number;
    fromX: number;
    fromY: number;
    width: number;
    height: number;
    elementWidth: number;
    elementHeight: number;
    size: number;
    resize: boolean;
  } | null>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const active = design.elements.find((e) => e.id === selected);
  const shown = rows.length ? { ...row, ...rows[dataIndex] } : row;
  const qrWarning =
    active?.kind === 'qr'
      ? qrSizeWarning(
          labelText(active.text, shown, start + dataIndex),
          Math.min(active.width, active.height),
          LABEL_DPI,
        )
      : null;
  const total = rows.length || copies;
  const feeds = Math.ceil(total / design.perFeed);
  const fields = Array.from(new Set([...Object.keys(row), ...Object.keys(shown)])).slice(0, 24);
  const knownFolders = [
    ...new Set([...folders, ...templates.map((d) => d.folder ?? ''), design.folder ?? '']),
  ]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
  useEffect(() => {
    let live = true;
    void Promise.all([workspace.list(), workspace.folders?.() ?? Promise.resolve([])])
      .then(([found, savedFolders]) => {
        if (live) {
          setTemplates(found);
          setFolders(savedFolders);
          const last = [...found].reverse().find((d) => d.savedAs !== 'printed') ?? found.at(-1);
          const wanted = open === null ? undefined : found.find((d) => d.id === open);
          const first = wanted ?? (standalone ? last : undefined);
          if (first) {
            setDesign(structuredClone(first));
            setRow({ ...seed(), ...first.data });
            // A label saved with a batch, such as vial labels for several fly
            // stocks, opens ready to print the whole batch.
            setRows(first.rows ?? []);
            setDataIndex(0);
          }
        }
      })
      .catch((err: unknown) => {
        if (live) setError(errorText(err));
      });
    return () => {
      live = false;
    };
  }, [workspace, standalone, open]);
  useEffect(() => {
    let live = true;
    const sample = Array.from(
      { length: rows.length ? design.perFeed : Math.min(design.perFeed, copies) },
      (_, i) =>
        rows.length ? (rows[dataIndex + i] ? { ...row, ...rows[dataIndex + i] } : undefined) : row,
    ).filter((r): r is LabelRow => r !== undefined);
    void Promise.all([
      renderFeed(design, sample, start + dataIndex),
      renderLabel(
        design,
        rows.length ? { ...row, ...rows[dataIndex] } : row,
        start + dataIndex,
        false,
        4,
      ),
    ])
      .then(([c, label]) => {
        if (live) {
          setPreview(c.toDataURL());
          setArtwork(label.toDataURL());
          setPreviewError('');
        }
      })
      .catch((err: unknown) => {
        if (live) setPreviewError(errorText(err));
      });
    return () => {
      live = false;
    };
  }, [design, row, rows, start, dataIndex, copies]);
  useEffect(() => {
    const refresh = () => {
      setRow((r) => ({ ...r }));
    };
    const timer = setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  useEffect(() => {
    if (confirm && !dialog.current?.open) dialog.current?.showModal();
    if (!confirm) dialog.current?.close();
  }, [confirm]);
  useEffect(() => {
    if (saveAsOpen && !saveAsDialog.current?.open) saveAsDialog.current?.showModal();
    if (!saveAsOpen) saveAsDialog.current?.close();
  }, [saveAsOpen]);
  useEffect(() => {
    if (imageGalleryOpen && !imageDialog.current?.open) imageDialog.current?.showModal();
    if (!imageGalleryOpen) imageDialog.current?.close();
  }, [imageGalleryOpen]);
  const act = async (run: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await run();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  function change(patch: Partial<LabelDesign>) {
    setDesign((d) => ({ ...d, ...patch }));
  }
  function edit(patch: Partial<LabelElement>) {
    setDesign((d) => ({
      ...d,
      elements: d.elements.map((e) => (e.id === selected ? { ...e, ...patch } : e)),
    }));
  }
  function duplicateElement(element: LabelElement) {
    if (design.elements.length >= 100) return;
    const clone = {
      ...element,
      id: crypto.randomUUID(),
      x: Math.max(-design.width, Math.min(design.width, element.x + 1)),
      y: Math.max(-design.height, Math.min(design.height, element.y + 1)),
    };
    change({ elements: [...design.elements, clone] });
    setSelected(clone.id);
  }
  function deleteElement(element: LabelElement) {
    setRemoved({
      designId: design.id,
      element,
      index: design.elements.findIndex((e) => e.id === element.id),
    });
    change({ elements: design.elements.filter((e) => e.id !== element.id) });
    setSelected(null);
    setShowProperties(false);
  }
  function restoreElement() {
    if (
      !removed ||
      removed.designId !== design.id ||
      design.elements.some((e) => e.id === removed.element.id)
    )
      return;
    const elements = [...design.elements];
    elements.splice(removed.index, 0, removed.element);
    change({ elements });
    setSelected(removed.element.id);
    setRemoved(null);
  }
  function focusContent() {
    contentInput.current?.focus();
    contentInput.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  async function saveDesign() {
    await workspace.save({
      ...design,
      data: row,
      savedAs: 'template',
      savedAt: new Date().toISOString(),
    });
    setTemplates(await workspace.list());
    setNotice('Template saved.');
  }
  function openDesign(d: LabelDesign) {
    setDesign(structuredClone(d));
    setRow({ ...seed(), ...d.data });
    // A label saved with a batch, such as vial labels for several fly stocks,
    // opens ready to print the whole batch.
    setRows(d.rows ?? []);
    setDataIndex(0);
    setSelected(null);
    setShowProperties(!standalone);
    setTab('design');
  }
  function exportForPhone(labels: LabelDesign[]) {
    return act(async () => {
      const text = labelPack(labels);
      setNotice(await exportLabelFile('BenchWork-labels.labelpack.json', text));
    });
  }
  function add(kind: LabelKind) {
    if (kind === 'image') {
      imageInput.current?.click();
      return;
    }
    const e = { ...newLabelElement(kind), ...(kind === 'text' ? { text: 'Your text' } : {}) };
    change({ elements: [...design.elements, e] });
    setSelected(e.id);
  }
  async function importTemplate(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    await act(async () => {
      if (f.size > LABEL_PACK_LIMIT) throw new Error('Choose a label pack below 25 MB.');
      const imported = unpackLabels(await f.text(), keepAlignment ? design : undefined);
      let count = 0;
      try {
        if (workspace.saveMany) {
          await workspace.saveMany(imported);
          count = imported.length;
        } else
          for (const d of imported) {
            await workspace.save(d);
            count++;
          }
      } catch (err) {
        throw new Error(
          `Imported ${String(count)} of ${String(imported.length)} labels. ${errorText(err)}`,
        );
      } finally {
        setTemplates(await workspace.list());
      }
      const first = imported[0];
      if (first) openDesign(first);
      setNotice(
        `${String(imported.length)} ${imported.length === 1 ? 'label' : 'labels'} imported and saved. Existing labels were kept. ${keepAlignment ? 'Matching paper uses this device print alignment.' : 'Imported print alignment was kept.'}`,
      );
    });
  }

  async function importRows(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    await act(async () => {
      if (f.size > 10 * 1024 * 1024) throw new Error('Choose a spreadsheet below 10 MB.');
      const XLSX = await import('xlsx');
      const book = XLSX.read(await f.arrayBuffer(), {
        type: 'array',
        raw: f.name.toLowerCase().endsWith('.csv'),
      });
      const sheet = book.Sheets[book.SheetNames[0] ?? ''];
      if (!sheet) throw new Error('No worksheet found.');
      const values = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: '',
        raw: false,
      });
      if (values.length > 500) throw new Error('Use at most 500 spreadsheet rows per job.');
      const mapped = values.map((r) =>
        Object.fromEntries(
          Object.entries(r)
            .slice(0, 100)
            .map(([k, v]) => [
              k.slice(0, 100),
              (v instanceof Date
                ? v.toISOString()
                : ['string', 'number', 'boolean'].includes(typeof v)
                  ? String(v)
                  : ''
              ).slice(0, 2000),
            ]),
        ),
      );
      if (!mapped.length)
        throw new Error(
          'The first worksheet has no data rows. Use column headings in the first row.',
        );
      setRows(mapped);
      setDataIndex(0);
      setNotice(`${String(mapped.length)} data rows loaded. Nothing has been printed.`);
    });
  }
  async function importImage(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    await act(async () => {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type) || f.size > 5 * 1024 * 1024)
        throw new Error('Choose a PNG, JPEG or WebP image below 5 MB.');
      const bitmap = await createImageBitmap(f);
      try {
        const c = document.createElement('canvas');
        const scale = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height));
        c.width = Math.round(bitmap.width * scale);
        c.height = Math.round(bitmap.height * scale);
        const ctx = c.getContext('2d');
        if (!ctx) throw new Error('Image drawing unavailable.');
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(bitmap, 0, 0, c.width, c.height);
        const image = c.toDataURL('image/png');
        if (image.length > 750000) throw new Error('Try a smaller image for this label.');
        const element = { ...newLabelElement('image'), width: 12, height: 10, image };
        change({ elements: [...design.elements, element] });
        setSelected(element.id);
      } finally {
        bitmap.close();
      }
    });
  }
  function moveElement(clientX: number, clientY: number) {
    const from = drag.current;
    if (!from) return;
    const dx = ((clientX - from.fromX) * (design.width + BLEED * 2)) / from.width;
    const dy = ((clientY - from.fromY) * (design.height + BLEED * 2)) / from.height;
    setDesign((d) => ({
      ...d,
      elements: d.elements.map((layer) => {
        if (layer.id !== from.id) return layer;
        if (!from.resize)
          return {
            ...layer,
            x: Math.round(Math.max(-d.width, Math.min(d.width, from.x + dx)) * 4) / 4,
            y: Math.round(Math.max(-d.height, Math.min(d.height, from.y + dy)) * 4) / 4,
          };
        const angle = (layer.rotation * Math.PI) / 180;
        const width = Math.max(
          0.5,
          Math.min(d.width, from.elementWidth + dx * Math.cos(angle) + dy * Math.sin(angle)),
        );
        const height = Math.max(
          0.5,
          Math.min(d.height, from.elementHeight - dx * Math.sin(angle) + dy * Math.cos(angle)),
        );
        return {
          ...layer,
          width,
          height,
          ...(layer.kind === 'text'
            ? { size: Math.max(0.8, Math.min(20, (from.size * height) / from.elementHeight)) }
            : {}),
        };
      }),
    }));
  }
  function moveLayer(delta: number) {
    if (!active) return;
    const elements = [...design.elements],
      index = elements.findIndex((e) => e.id === selected),
      to = Math.max(0, Math.min(elements.length - 1, index + delta));
    elements.splice(index, 1);
    elements.splice(to, 0, active);
    change({ elements });
  }
  let size = { width: design.width, height: design.height * design.perFeed };
  try {
    size = feedSize(design);
  } catch {
    /* Render displays the validation message. */
  }
  return (
    <div className={`label-studio ${standalone ? 'label-standalone' : ''}`}>
      <header className="label-header">
        <div className="label-title">
          <span className="label-eyebrow">BENCHWORK</span>
          <h1>Label Studio</h1>
        </div>
        <label>
          Template name
          <input
            value={design.name}
            maxLength={100}
            onChange={(e) => {
              change({ name: e.target.value });
            }}
          />
        </label>
        <div className="label-header-actions">
          <button
            disabled={busy}
            onClick={() => {
              setDesign(newLabelOnPaper(design));
              setTab('design');
              setSelected(null);
              setShowProperties(false);
              setRows([]);
            }}
          >
            <Plus size={16} />
            New label
          </button>

          <button
            className={`label-connection-badge ${connected ? 'is-connected' : ''}`}
            onClick={() => {
              setTab('printer');
            }}
            aria-label="Printer connection settings"
          >
            <Bluetooth size={15} />
            {connected ? 'B3S connected' : connecting ? 'Connecting' : 'Connect printer'}
          </button>
        </div>
      </header>
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="label-notice">
          {notice}
        </p>
      )}
      <nav className="label-tabs" aria-label="Label Studio views">
        {(['design', 'library', 'batch', 'printer'] as const).map((view) => (
          <button
            key={view}
            aria-pressed={tab === view}
            onClick={() => {
              setTab(view);
            }}
          >
            {
              {
                design: 'Design',
                library: 'Library',
                batch: 'Batch data',
                printer: 'Printer settings',
              }[view]
            }
          </button>
        ))}
      </nav>
      <fieldset
        disabled={busy}
        className={`label-editor label-view-${tab} ${showProperties && active ? 'label-properties-open' : ''}`}
      >
        <aside className="label-controls" hidden={tab !== 'library' && tab !== 'printer'}>
          <div hidden={tab !== 'library'}>
            <LabelLibrary
              templates={templates}
              folders={knownFolders}
              onOpen={openDesign}
              keepAlignment={keepAlignment}
              onKeepAlignment={setKeepAlignment}
              onImport={(e) => void importTemplate(e)}
              onExport={exportForPhone}
              onCreateFolder={(name) =>
                act(async () => {
                  const folder = labelFolder(name);
                  if (!folder) throw new Error('Enter a folder name.');
                  await workspace.createFolder?.(folder);
                  setFolders((f) => [...new Set([...f, folder])]);
                })
              }
              onMove={(ids, folder) =>
                act(async () => {
                  for (const d of templates.filter((d) => ids.includes(d.id)))
                    await workspace.save({ ...d, folder });
                  if (ids.includes(design.id)) change({ folder });
                  setTemplates(await workspace.list());
                  setNotice('Labels moved.');
                })
              }
              onRename={(d, name) =>
                act(async () => {
                  await workspace.save({ ...d, name });
                  if (d.id === design.id) change({ name });
                  setTemplates(await workspace.list());
                  setNotice(`Renamed to ${name}.`);
                })
              }
              onDuplicate={(d) =>
                act(async () => {
                  const copy = {
                    ...structuredClone(d),
                    id: crypto.randomUUID(),
                    name: `${d.name} copy`,
                    savedAs: 'template' as const,
                    savedAt: new Date().toISOString(),
                  };
                  await workspace.save(copy);
                  setTemplates(await workspace.list());
                  setNotice(`${copy.name} saved.`);
                })
              }
              {...(workspace.remove
                ? {
                    onDelete: (d: LabelDesign) =>
                      act(async () => {
                        if (!(await workspace.remove?.(d))) return;
                        setTemplates(await workspace.list());
                        setNotice(`${d.name} deleted.`);
                      }),
                  }
                : {})}
            />
          </div>
          <section hidden={tab !== 'printer'}>
            <h2>Paper and calibration</h2>
            <div className="label-two">
              <NumberField
                label="Label width (mm)"
                value={design.width}
                min={5}
                max={72}
                onChange={(width) => {
                  change({ width });
                }}
              />
              <NumberField
                label="Label height (mm)"
                value={design.height}
                min={5}
                max={150}
                onChange={(height) => {
                  change({ height });
                }}
              />
            </div>
            <label>
              Labels per feed
              <select
                value={design.perFeed}
                onChange={(e) => {
                  change({ perFeed: Number(e.target.value) === 1 ? 1 : 2 });
                }}
              >
                <option value={1}>One</option>
                <option value={2}>Two</option>
              </select>
            </label>
            <label>
              Arrangement
              <select
                value={design.layout}
                onChange={(e) => {
                  change({ layout: e.target.value === 'across' ? 'across' : 'stacked' });
                }}
              >
                <option value="stacked">Stacked along the feed</option>
                <option value="across">Side by side across the roll</option>
              </select>
            </label>
            <NumberField
              label="Internal gap (mm)"
              value={design.gap}
              min={0}
              max={10}
              step={0.25}
              onChange={(gap) => {
                change({ gap });
              }}
            />
            <div className="label-two">
              <NumberField
                label="Horizontal offset (mm)"
                value={design.offsetX}
                min={-10}
                max={10}
                step={0.25}
                onChange={(offsetX) => {
                  change({ offsetX });
                }}
              />
              <NumberField
                label="Vertical offset (mm)"
                value={design.offsetY}
                min={-10}
                max={10}
                step={0.25}
                onChange={(offsetY) => {
                  change({ offsetY });
                }}
              />
            </div>
            <NumberField
              label="Print density"
              value={design.density}
              min={1}
              max={5}
              onChange={(density) => {
                change({ density: Math.round(density) });
              }}
            />
            <NumberField
              label="Black threshold"
              value={design.threshold}
              min={1}
              max={254}
              onChange={(threshold) => {
                change({ threshold: Math.round(threshold) });
              }}
            />
            <p className="hint">
              Positive offsets move artwork right or down. B3S starting profile: 50 × 15 mm, two
              stacked, gap 0, vertical offset −0.75 mm.
            </p>
          </section>
        </aside>
        <main className="label-stage" hidden={tab === 'library' || tab === 'printer'}>
          <div hidden={tab !== 'design'}>
            <div className="label-design-options" hidden={standalone}>
              <label>
                Label folder
                <select
                  aria-label="Label folder"
                  value={design.folder ?? ''}
                  onChange={(e) => {
                    change({ folder: e.target.value });
                  }}
                >
                  <option value="">Unfiled</option>
                  {knownFolders.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>
              <button
                disabled={busy}
                onClick={() => void exportForPhone([{ ...design, data: shown }])}
              >
                <Download size={16} />
                Export for phone
              </button>
            </div>{' '}
            <div className="label-canvas-area">
              <div className="label-paper-caption">
                {design.width} × {design.height} mm · drag to move · corner grip to resize
              </div>
              <svg
                className="label-layout"
                style={{ pointerEvents: busy ? 'none' : undefined }}
                viewBox={`${String(-BLEED)} ${String(-BLEED)} ${String(design.width + BLEED * 2)} ${String(design.height + BLEED * 2)}`}
                role="img"
                aria-label="Label design canvas"
              >
                <rect width={design.width} height={design.height} fill="white" />
                {artwork && (
                  <image
                    href={artwork}
                    width={design.width}
                    height={design.height}
                    pointerEvents="none"
                  />
                )}
                {design.elements.map((element) => (
                  <g
                    key={element.id}
                    transform={`translate(${String(element.x)} ${String(element.y)}) rotate(${String(element.rotation)})`}
                  >
                    <rect
                      width={element.width}
                      height={element.height}
                      fill="transparent"
                      rx={0.25}
                      stroke={
                        selected === element.id ? 'var(--label-selection, #64748b)' : 'transparent'
                      }
                      strokeDasharray={selected === element.id ? '0.45 0.25' : undefined}
                      strokeWidth={0.1}
                      tabIndex={0}
                      role="button"
                      aria-label={`Select ${kindName(element.kind)}: ${element.text.slice(0, 40)}`}
                      onClick={() => {
                        setSelected(element.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Delete' || e.key === 'Backspace') {
                          e.preventDefault();
                          deleteElement(element);
                          return;
                        }
                        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
                          e.preventDefault();
                          duplicateElement(element);
                          return;
                        }
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          setSelected(element.id);
                          setTimeout(focusContent, 0);
                          return;
                        }
                        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
                          e.preventDefault();
                          setSelected(element.id);
                          const delta = e.shiftKey ? 1 : 0.25;
                          setDesign((d) => ({
                            ...d,
                            elements: d.elements.map((layer) =>
                              layer.id !== element.id
                                ? layer
                                : {
                                    ...layer,
                                    x: Math.max(
                                      -d.width,
                                      Math.min(
                                        d.width,
                                        layer.x +
                                          (e.key === 'ArrowRight'
                                            ? delta
                                            : e.key === 'ArrowLeft'
                                              ? -delta
                                              : 0),
                                      ),
                                    ),
                                    y: Math.max(
                                      -d.height,
                                      Math.min(
                                        d.height,
                                        layer.y +
                                          (e.key === 'ArrowDown'
                                            ? delta
                                            : e.key === 'ArrowUp'
                                              ? -delta
                                              : 0),
                                      ),
                                    ),
                                  },
                            ),
                          }));
                        }
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelected(element.id);
                        }
                      }}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.preventDefault();
                        setSelected(element.id);
                        e.currentTarget.setPointerCapture(e.pointerId);
                        const box = e.currentTarget.ownerSVGElement?.getBoundingClientRect();
                        if (box)
                          drag.current = {
                            id: element.id,
                            x: element.x,
                            y: element.y,
                            fromX: e.clientX,
                            fromY: e.clientY,
                            width: box.width,
                            height: box.height,
                            elementWidth: element.width,
                            elementHeight: element.height,
                            size: element.size,
                            resize: false,
                          };
                      }}
                      onPointerMove={(e) => {
                        moveElement(e.clientX, e.clientY);
                      }}
                      onPointerUp={() => {
                        drag.current = null;
                      }}
                      onLostPointerCapture={() => {
                        drag.current = null;
                      }}
                      onPointerCancel={() => {
                        drag.current = null;
                      }}
                    />
                    {selected === element.id && (
                      <g>
                        <rect
                          className="label-resize-handle"
                          role="button"
                          aria-label="Resize selected element"
                          tabIndex={0}
                          x={element.width - 2}
                          y={element.height - 2}
                          width={4}
                          height={4}
                          rx={0.35}
                          fill="transparent"
                          stroke="none"
                          onPointerDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            e.currentTarget.setPointerCapture(e.pointerId);
                            const box = e.currentTarget.ownerSVGElement?.getBoundingClientRect();
                            if (box)
                              drag.current = {
                                id: element.id,
                                x: element.x,
                                y: element.y,
                                fromX: e.clientX,
                                fromY: e.clientY,
                                width: box.width,
                                height: box.height,
                                elementWidth: element.width,
                                elementHeight: element.height,
                                size: element.size,
                                resize: true,
                              };
                          }}
                          onPointerMove={(e) => {
                            moveElement(e.clientX, e.clientY);
                          }}
                          onPointerUp={() => {
                            drag.current = null;
                          }}
                          onLostPointerCapture={() => {
                            drag.current = null;
                          }}
                          onPointerCancel={() => {
                            drag.current = null;
                          }}
                          onKeyDown={(e) => {
                            const delta = e.shiftKey ? 1 : 0.25;
                            if (
                              ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key)
                            ) {
                              e.preventDefault();
                              edit({
                                width: Math.max(
                                  0.2,
                                  Math.min(
                                    design.width,
                                    element.width +
                                      (e.key === 'ArrowRight'
                                        ? delta
                                        : e.key === 'ArrowLeft'
                                          ? -delta
                                          : 0),
                                  ),
                                ),
                                height: Math.max(
                                  0.2,
                                  Math.min(
                                    design.height,
                                    element.height +
                                      (e.key === 'ArrowDown'
                                        ? delta
                                        : e.key === 'ArrowUp'
                                          ? -delta
                                          : 0),
                                  ),
                                ),
                              });
                            }
                          }}
                        />
                        <circle
                          cx={element.width}
                          cy={element.height}
                          r={0.65}
                          fill="white"
                          stroke="var(--label-selection, #64748b)"
                          strokeWidth={0.12}
                          pointerEvents="none"
                        />
                      </g>
                    )}
                  </g>
                ))}
              </svg>
              {previewError && (
                <p role="alert" className="label-canvas-error">
                  {previewError}
                </p>
              )}
              <div className="label-object-tools" aria-label="Selected element actions">
                {active ? (
                  <>
                    <div className="label-object-heading">
                      <strong>{kindName(active.kind)} selected</strong>
                      <button
                        aria-label="Deselect element"
                        onClick={() => {
                          setSelected(null);
                          setShowProperties(false);
                        }}
                      >
                        <Check size={16} />
                        Done
                      </button>
                    </div>
                    <div className="label-context-actions">
                      {['text', 'qr', 'barcode'].includes(active.kind) && (
                        <button onClick={focusContent}>
                          <Type size={17} />
                          Edit text
                        </button>
                      )}
                      <button
                        aria-label="Copy selected element"
                        disabled={design.elements.length >= 100}
                        onClick={() => {
                          duplicateElement(active);
                        }}
                      >
                        <Copy size={17} />
                        Copy
                      </button>
                      <button
                        aria-label="Delete selected element"
                        className="label-delete-action"
                        onClick={() => {
                          deleteElement(active);
                        }}
                      >
                        <Trash2 size={17} />
                        Delete
                      </button>
                      <button
                        aria-pressed={showProperties}
                        onClick={() => {
                          setShowProperties((v) => !v);
                        }}
                      >
                        <SlidersHorizontal size={17} />
                        Style and size
                      </button>
                    </div>
                    {active.kind === 'text' &&
                      (active.text === '{today}' || /^\d{2}\/\d{2}\/\d{4}$/.test(active.text)) && (
                        <label className="label-check">
                          <input
                            type="checkbox"
                            checked={active.text === '{today}'}
                            onChange={(e) => {
                              edit({ text: e.target.checked ? '{today}' : today() });
                            }}
                          />
                          Always use today's date
                        </label>
                      )}
                    {['text', 'qr', 'barcode'].includes(active.kind) && (
                      <label>
                        Content
                        <textarea
                          ref={contentInput}
                          rows={2}
                          value={active.text === '{today}' ? today() : active.text}
                          disabled={active.text === '{today}'}
                          onChange={(e) => {
                            edit({ text: e.target.value });
                          }}
                        />
                      </label>
                    )}
                    {active.kind === 'qr' && qrWarning && (
                      <p role="alert" className="hint">
                        {qrWarning}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="label-selection-hint">
                    Tap text or an image on the label to edit, copy or delete it.
                  </p>
                )}
                {removed?.designId === design.id &&
                  !design.elements.some((e) => e.id === removed.element.id) && (
                    <button disabled={design.elements.length >= 100} onClick={restoreElement}>
                      <Undo2 size={16} />
                      Undo delete
                    </button>
                  )}
              </div>
              <div className="label-toolbar">
                {(['text', 'image'] as const).map((kind) => (
                  <button
                    key={kind}
                    disabled={design.elements.length >= 100}
                    onClick={() => {
                      add(kind);
                    }}
                  >
                    {kind === 'text' ? <Type size={22} /> : <ImagePlus size={22} />}
                    {kindName(kind)}
                  </button>
                ))}
                <button
                  disabled={design.elements.length >= 100}
                  onClick={() => {
                    const element = {
                      ...newLabelElement('text'),
                      text: '{today}',
                      y: Math.max(0, Math.min(design.height - 4, 8)),
                      width: 22,
                      height: 4,
                      size: 2,
                    };
                    change({ elements: [...design.elements, element] });
                    setSelected(element.id);
                  }}
                >
                  <CalendarDays size={22} />
                  Date
                </button>
                <button
                  disabled={design.elements.length >= 100}
                  onClick={() => {
                    setImageSearch('');
                    setImageGalleryOpen(true);
                  }}
                >
                  <ImagePlus size={22} />
                  Lab images
                </button>
                <details className="label-more">
                  <summary>More elements</summary>
                  <div className="label-mini-actions">
                    {kinds
                      .filter((kind) => kind !== 'text' && kind !== 'image')
                      .map((kind) => (
                        <button
                          key={kind}
                          disabled={design.elements.length >= 100}
                          onClick={() => {
                            add(kind);
                          }}
                        >
                          {kindName(kind)}
                        </button>
                      ))}
                  </div>
                </details>
                <input
                  ref={imageInput}
                  hidden
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void importImage(e)}
                />
              </div>
              <details className="label-objects">
                <summary>All objects ({design.elements.length})</summary>
                <div className="label-layer-list">
                  {design.elements.map((element, i) => (
                    <button
                      key={element.id}
                      aria-pressed={selected === element.id}
                      onClick={() => {
                        setSelected(element.id);
                      }}
                    >
                      {i + 1}. {kindName(element.kind)}{' '}
                      {labelText(element.text, shown, start + dataIndex).slice(0, 40)}
                    </button>
                  ))}
                </div>
              </details>
              <details className="label-print-preview">
                <summary>Print preview</summary>
                <p className="hint">
                  Printer view at 203 dpi, including calibration. Artwork beyond the label edge is
                  cropped.
                </p>
                {previewError ? (
                  <p role="alert">{previewError}</p>
                ) : (
                  preview && (
                    <img
                      src={preview}
                      alt="Actual monochrome label print preview"
                      style={{ aspectRatio: `${String(size.width)} / ${String(size.height)}` }}
                    />
                  )
                )}
              </details>
            </div>
            {fields.some((key) =>
              design.elements.some(
                (e) => ['text', 'qr', 'barcode'].includes(e.kind) && e.text.includes(`{${key}}`),
              ),
            ) && (
              <section>
                <h2>Label text</h2>
                <div className="label-two">
                  {fields
                    .filter((key) =>
                      design.elements.some(
                        (e) =>
                          ['text', 'qr', 'barcode'].includes(e.kind) && e.text.includes(`{${key}}`),
                      ),
                    )
                    .map((key) => (
                      <label key={key}>
                        {key}
                        <input
                          value={shown[key] ?? ''}
                          disabled={rows.length > 0}
                          onChange={(e) => {
                            setRow((r) => ({ ...r, [key]: e.target.value }));
                          }}
                        />
                      </label>
                    ))}
                </div>
              </section>
            )}
          </div>
          <section className="label-data" hidden={tab !== 'batch'}>
            <h2>Label data</h2>
            <p className="hint">
              Use fields such as {'{name}'}, {'{id}'}, {'{date}'} and {'{n}'} in text, QR codes and
              barcodes.
            </p>
            <div className="label-two">
              {fields.map((key) => (
                <label key={key}>
                  {key}
                  <input
                    value={shown[key] ?? ''}
                    disabled={rows.length > 0}
                    onChange={(e) => {
                      setRow((r) => ({ ...r, [key]: e.target.value }));
                    }}
                  />
                </label>
              ))}
            </div>
            <div className="label-mini-actions">
              <label className="label-file-button">
                <Upload size={15} />
                CSV or Excel batch
                <input type="file" accept=".csv,.xlsx,.xls" onChange={(e) => void importRows(e)} />
              </label>
              {workspace.records && (
                <button
                  onClick={() =>
                    void act(async () => {
                      const found = (await workspace.records?.()) ?? [];
                      setRecords(found);
                      setNotice(`${String(found.length)} BenchWork records available.`);
                    })
                  }
                >
                  Load BenchWork records
                </button>
              )}
              {rows.length > 0 && (
                <button
                  onClick={() => {
                    setRows([]);
                    setDataIndex(0);
                  }}
                >
                  Clear batch
                </button>
              )}
            </div>
            {records.length > 0 && (
              <label>
                BenchWork item
                <select
                  aria-label="BenchWork label item"
                  value=""
                  onChange={(e) => {
                    const found = records[Number(e.target.value)];
                    if (found) {
                      setRow(found);
                      setRows([]);
                    }
                  }}
                >
                  <option value="">Choose one record</option>
                  {records.map((r, i) => (
                    <option key={i} value={i}>
                      {r['name']} · {r['id']}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {records.length > 0 && (
              <button
                onClick={() => {
                  setRows(records);
                  setDataIndex(0);
                }}
              >
                Use all loaded records as a batch
              </button>
            )}
            {rows.length > 0 && (
              <label>
                Preview batch row
                <select
                  value={dataIndex}
                  onChange={(e) => {
                    setDataIndex(Number(e.target.value));
                  }}
                >
                  {rows.map((r, i) => (
                    <option value={i} key={i}>
                      {i + 1} · {r['name'] ?? r['id'] ?? Object.values(r)[0]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="label-two">
              <NumberField
                label="Sequence starts at"
                value={start}
                min={0}
                max={999999}
                onChange={(v) => {
                  setStart(Math.round(v));
                }}
              />
            </div>
          </section>
        </main>
        <aside className="label-inspector" hidden={tab !== 'design' || !showProperties || !active}>
          {active && (
            <section>
              <h2>{kindName(active.kind)} properties</h2>
              <div className="label-two">
                <NumberField
                  label="Width (mm)"
                  value={active.width}
                  min={0.2}
                  max={design.width}
                  step={0.25}
                  onChange={(width) => {
                    edit({ width });
                  }}
                />
                <NumberField
                  label="Height (mm)"
                  value={active.height}
                  min={0.2}
                  max={design.height}
                  step={0.25}
                  onChange={(height) => {
                    edit({ height });
                  }}
                />
              </div>
              <details>
                <summary>Position and rotation</summary>
                <div className="label-two">
                  <NumberField
                    label="X (mm)"
                    value={active.x}
                    min={-design.width}
                    max={design.width}
                    step={0.25}
                    onChange={(x) => {
                      edit({ x });
                    }}
                  />
                  <NumberField
                    label="Y (mm)"
                    value={active.y}
                    min={-design.height}
                    max={design.height}
                    step={0.25}
                    onChange={(y) => {
                      edit({ y });
                    }}
                  />
                </div>{' '}
                <label>
                  Rotation
                  <select
                    value={active.rotation}
                    onChange={(e) => {
                      edit({ rotation: Number(e.target.value) as LabelElement['rotation'] });
                    }}
                  >
                    {[0, 90, 180, 270].map((v) => (
                      <option value={v} key={v}>
                        {v}°
                      </option>
                    ))}
                  </select>
                </label>
              </details>
              {active.kind === 'text' && (
                <>
                  <TextSizeField
                    size={active.size}
                    onChange={(size) => {
                      edit({ size });
                    }}
                  />
                  <label>
                    Font
                    <select
                      aria-label="Font"
                      value={active.font}
                      onChange={(e) => {
                        edit({ font: e.target.value as LabelElement['font'] });
                      }}
                    >
                      {labelFonts.map((font) => (
                        <option value={font.id} key={font.id}>
                          {font.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Alignment
                    <select
                      value={active.align}
                      onChange={(e) => {
                        edit({ align: e.target.value as LabelElement['align'] });
                      }}
                    >
                      <option value="left">Left</option>
                      <option value="center">Centre</option>
                      <option value="right">Right</option>
                    </select>
                  </label>
                  <NumberField
                    label="Line spacing"
                    value={active.lineSpacing ?? 1.2}
                    min={0.8}
                    max={3}
                    step={0.1}
                    onChange={(lineSpacing) => {
                      edit({ lineSpacing });
                    }}
                  />
                  <label className="label-check">
                    <input
                      type="checkbox"
                      checked={active.fit ?? false}
                      onChange={(e) => {
                        edit({ fit: e.target.checked });
                      }}
                    />
                    Shrink to fit
                  </label>
                  <label className="label-check">
                    <input
                      type="checkbox"
                      checked={active.italic ?? false}
                      onChange={(e) => {
                        edit({ italic: e.target.checked });
                      }}
                    />
                    Italic
                  </label>
                  <label className="label-check">
                    <input
                      type="checkbox"
                      checked={active.underline ?? false}
                      onChange={(e) => {
                        edit({ underline: e.target.checked });
                      }}
                    />
                    Underline
                  </label>
                  <label className="label-check">
                    <input
                      type="checkbox"
                      checked={active.bold}
                      onChange={(e) => {
                        edit({ bold: e.target.checked });
                      }}
                    />
                    Bold
                  </label>
                </>
              )}
              <div className="label-mini-actions">
                <button
                  onClick={() => {
                    edit({ x: Math.max(0, (design.width - active.width) / 2) });
                  }}
                >
                  Centre horizontally
                </button>
                <button
                  onClick={() => {
                    edit({ y: Math.max(0, (design.height - active.height) / 2) });
                  }}
                >
                  Centre vertically
                </button>
                <button
                  aria-label="Move layer up"
                  onClick={() => {
                    moveLayer(1);
                  }}
                >
                  <ArrowUp size={15} />
                </button>
                <button
                  aria-label="Move layer down"
                  onClick={() => {
                    moveLayer(-1);
                  }}
                >
                  <ArrowDown size={15} />
                </button>
              </div>
            </section>
          )}
        </aside>
      </fieldset>
      <section
        className={`label-printer-panel ${tab !== 'printer' ? 'label-printer-compact' : ''}`}
      >
        <div hidden={tab !== 'printer'}>
          <h2>
            <Bluetooth size={18} />
            NIIMBOT B3S
          </h2>
          <p>{printerName}</p>
        </div>
        <div className="label-mini-actions" hidden={tab !== 'printer'}>
          <button
            disabled={busy || connecting}
            onClick={() =>
              void act(async () => {
                const found = await printer.scan();
                setDevices(found);
                setDevice(found[0]?.id ?? '');
                if (found.length === 1 && found[0] && connection.autoConnect)
                  await connection.connect(found[0].id);
                if (!found.length)
                  setNotice('No B3S found. Turn it on, keep it nearby and close the NIIMBOT app.');
              })
            }
          >
            Search printers
          </button>
          <select
            aria-label="Label printer"
            value={device}
            disabled={busy || connecting}
            onChange={(e) => {
              setDevice(e.target.value);
            }}
          >
            <option value="">Choose a printer</option>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} · {d.transport}
              </option>
            ))}
          </select>
          <button
            disabled={busy || connecting || !device}
            onClick={() =>
              void act(async () => {
                await connection.connect(device);
              })
            }
          >
            Connect
          </button>
          {connected && (
            <button
              disabled={busy || connecting}
              onClick={() =>
                void act(async () => {
                  await connection.disconnect();
                })
              }
            >
              Disconnect
            </button>
          )}
        </div>
        <label className="label-check" hidden={tab !== 'printer'}>
          <input
            type="checkbox"
            checked={connection.autoConnect}
            onChange={(e) => {
              connection.setAuto(e.target.checked);
            }}
          />
          Auto-connect to last printer
        </label>
        {!transport && tab === 'printer' && (
          <p>
            Browser Bluetooth needs you to click Connect. Automatic reconnection is available in the
            installed apps.
          </p>
        )}
        <div className="label-bottom-bar">
          <button
            className="label-save-button"
            aria-label="Save template"
            disabled={busy}
            onClick={() => void act(saveDesign)}
          >
            <Save size={20} />
            <span>
              Save<span className="label-desktop-word"> template</span>
            </span>
          </button>
          <button
            disabled={busy}
            onClick={() => {
              setCopyName(`${design.name} copy`);
              setCopyFolder(design.folder ?? '');
              setSaveAsOpen(true);
            }}
          >
            Save as
          </button>
          <button
            className="label-print-button"
            aria-label={`Review ${String(total)} labels`}
            disabled={busy || connecting || !connected || !!previewError}
            onClick={() => {
              try {
                labelBatches(rows, copies, design.perFeed);
                feedSize(design);
                setConfirm(true);
              } catch (err) {
                setError(errorText(err));
              }
            }}
          >
            <Printer size={18} />
            <span>
              Review {total}
              <span className="label-desktop-word"> labels</span>
            </span>
          </button>
        </div>
        {busy && progress && (
          <button
            onClick={() => {
              printer.stop();
              setProgress('Stopping after the current feed position…');
            }}
          >
            Stop after current pair
          </button>
        )}
        {progress && <p role="status">{progress}</p>}
      </section>
      <dialog
        ref={saveAsDialog}
        className="label-confirm"
        aria-label="Save label as"
        onCancel={(e) => {
          e.preventDefault();
          setSaveAsOpen(false);
        }}
      >
        <h2>Save a new label</h2>
        {error && <p role="alert">{error}</p>}
        <p className="hint">Keep the original and save this variation separately.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              const copy = copyLabelDesign({ ...design, data: row }, copyName, copyFolder);
              await workspace.save(copy);
              setTemplates(await workspace.list());
              openDesign(copy);
              setSaveAsOpen(false);
              setNotice('New label saved. The original is unchanged.');
            });
          }}
        >
          <label>
            New label name
            <input
              autoFocus
              required
              maxLength={100}
              value={copyName}
              onChange={(e) => {
                setCopyName(e.target.value);
              }}
            />
          </label>
          <label>
            Save in folder
            <select
              value={copyFolder}
              onChange={(e) => {
                setCopyFolder(e.target.value);
              }}
            >
              <option value="">Unfiled</option>
              {knownFolders.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
          <div className="label-mini-actions">
            <button
              type="button"
              onClick={() => {
                setSaveAsOpen(false);
              }}
            >
              Cancel
            </button>
            <button disabled={busy || !copyName.trim()}>Save new label</button>
          </div>
        </form>
      </dialog>
      <dialog
        ref={imageDialog}
        className="label-confirm label-image-gallery"
        aria-label="Add lab image"
        onCancel={(e) => {
          e.preventDefault();
          setImageGalleryOpen(false);
        }}
      >
        <h2>Lab image collection</h2>
        <p className="hint">Monochrome artwork for lab labels, ready to use offline.</p>
        <label>
          Search lab images
          <input
            type="search"
            value={imageSearch}
            onChange={(e) => {
              setImageSearch(e.target.value);
            }}
          />
        </label>
        <div className="label-image-grid">
          {labImages
            .filter((image) =>
              `${image.name} ${image.category}`.toLowerCase().includes(imageSearch.toLowerCase()),
            )
            .map((image) => (
              <button
                key={image.id}
                aria-label={`Add ${image.name}`}
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    const element = {
                      ...newLabelElement('image'),
                      x: Math.max(0, design.width - 12),
                      y: Math.max(0, (design.height - 10) / 2),
                      width: Math.min(10, design.width),
                      height: Math.min(10, design.height),
                      image: await labImagePng(image.id),
                    };
                    change({ elements: [...design.elements, element] });
                    setSelected(element.id);
                    setImageGalleryOpen(false);
                  })
                }
              >
                <LabImage id={image.id} />
                <strong>{image.name}</strong>
                <span>{image.category}</span>
              </button>
            ))}
        </div>
        <button
          onClick={() => {
            setImageGalleryOpen(false);
          }}
        >
          Close collection
        </button>
      </dialog>
      <dialog
        ref={dialog}
        className="label-confirm"
        aria-label="Review label print job"
        onCancel={(e) => {
          e.preventDefault();
          setConfirm(false);
        }}
      >
        <h2>Print {total} labels?</h2>
        <p>
          {feeds} feed position{feeds === 1 ? '' : 's'} · {design.width} × {design.height} mm ·{' '}
          {design.perFeed} per feed
        </p>
        {!rows.length && (
          <>
            <NumberField
              label="Number of labels"
              value={copies}
              min={1}
              max={500}
              onChange={(v) => {
                setCopies(Math.round(v));
              }}
            />
          </>
        )}
        {total % design.perFeed !== 0 && (
          <p>One spare label will be left blank on the final feed.</p>
        )}
        {preview && <img src={preview} alt="Print job preview" />}
        <p>
          Check that this roll matches the preview. If a job is interrupted, check the paper before
          printing again.
        </p>
        <div className="label-mini-actions">
          <button
            onClick={() => {
              setConfirm(false);
            }}
          >
            Cancel
          </button>
          <button
            onClick={() => {
              setConfirm(false);
              setProgress('Preparing print job…');
              void act(async () => {
                await printer.print(
                  design,
                  rows.length
                    ? rows.map((r) => ({ ...row, ...r }))
                    : Array.from({ length: copies }, () => row),
                  copies,
                  start,
                  (done, count) => {
                    setProgress(
                      `Sent ${String(done)} of ${String(count)} feed positions; waiting for the printer.`,
                    );
                  },
                );
                setProgress('Printer acknowledged completion.');
                try {
                  const printed = {
                    ...design,
                    id: crypto.randomUUID(),
                    savedAs: 'printed' as const,
                    savedAt: new Date().toISOString(),
                    name: `${design.name} · ${new Date().toLocaleString('en-GB')}`,
                    elements: design.elements.map((e) => ({
                      ...e,
                      text: labelText(e.text, rows.length ? { ...row, ...rows[0] } : row, start),
                    })),
                  };
                  await workspace.save(printed);
                  setTemplates(await workspace.list());
                } catch {
                  setError(
                    'Labels printed successfully, but the recent label could not be saved. Save your template separately.',
                  );
                }

                setNotice('Print job completed.');
              });
            }}
          >
            Print now
          </button>
        </div>
      </dialog>
    </div>
  );
}
/** Text size in points, as in Word: pick a common size or type any size. */
function TextSizeField({ size, onChange }: { size: number; onChange: (mm: number) => void }) {
  const points = mmToPoints(size);
  const [typed, setTyped] = useState<string | null>(null);
  const standard = (POINT_SIZES as readonly number[]).includes(points);
  const set = (pt: number) => {
    if (Number.isFinite(pt) && pt > 0) onChange(Math.max(0.8, Math.min(20, pointsToMm(pt))));
  };
  return (
    <div className="label-two label-text-size">
      <label>
        Text size
        <select
          aria-label="Text size"
          value={standard ? String(points) : 'other'}
          onChange={(e) => {
            if (e.target.value !== 'other') set(Number(e.target.value));
          }}
        >
          {POINT_SIZES.map((pt) => (
            <option key={pt} value={String(pt)}>
              {pt} pt
            </option>
          ))}
          {!standard && <option value="other">{points} pt</option>}
        </select>
      </label>
      <label>
        Custom (pt)
        <input
          type="number"
          aria-label="Custom text size in points"
          inputMode="decimal"
          min={3}
          max={56}
          step={0.5}
          value={typed ?? String(points)}
          onChange={(e) => {
            setTyped(e.target.value);
            if (e.target.value !== '') set(Number(e.target.value));
          }}
          onBlur={() => {
            setTyped(null);
          }}
        />
      </label>
    </div>
  );
}
function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          if (e.target.value === '') return;
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n)));
        }}
      />
    </label>
  );
}
