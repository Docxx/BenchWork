/**
 * A paper on a mind map: the assistant reads the PDF and the map's outline
 * and says what to add (a summary, the main findings and the figures) and
 * which card each belongs under. This file only works out the cards: where
 * they go, and accepting or discarding them. Suggested cards are saved in the
 * map marked `suggested`, so they wait there, faded, until the person
 * decides. The PDF is never changed.
 */
import { plainText } from './outline';
import { newId, type CanvasDoc, type CanvasItem, type CanvasLink } from './canvasFile';

/** A box on a PDF page, as fractions of its width and height. */
export interface PageBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PaperAnswer {
  summary: string;
  /** The card the paper hangs from, or empty for none. */
  paperUnder: string;
  findings: { text: string; page: number; under: string; newBranch: string }[];
  figures: {
    page: number;
    caption: string;
    /** Which finding it supports, from 0; -1 for none. */
    finding: number;
    /** An already chosen figure's picture in the vault, or empty. */
    known: string;
    box: PageBox;
  }[];
}

const string = (description: string) => ({ type: 'string', description });

/** What the assistant answers with. Every object is closed, as strict tools need. */
export const PAPER_SCHEMA = {
  type: 'object',
  properties: {
    summary: string(
      'Two to four sentences: what the paper asked, how, and what it found. Plain text.',
    ),
    paper_under: string(
      'The id of the card the paper relates to most, from the map outline, or "" for none.',
    ),
    findings: {
      type: 'array',
      description: 'The main findings, three to six, most important first.',
      items: {
        type: 'object',
        properties: {
          text: string('One finding in one or two plain sentences.'),
          page: { type: 'integer', description: 'The PDF page it is on, from 1.' },
          under: string('The id of the card it belongs under, from the map outline, or "".'),
          new_branch: string(
            'When no card fits: a short title for a new branch to put it under; otherwise "".',
          ),
        },
        required: ['text', 'page', 'under', 'new_branch'],
        additionalProperties: false,
      },
    },
    figures: {
      type: 'array',
      description: 'The figures worth having on the map, at most six.',
      items: {
        type: 'object',
        properties: {
          page: { type: 'integer', description: 'The PDF page it is on, from 1.' },
          caption: string('Its label and a short caption, such as "Fig. 2: Drs-GFP in fat body".'),
          finding: {
            type: 'integer',
            description: 'The index (from 0) of the finding it supports, or -1.',
          },
          known: string('The picture path of an already chosen figure listed, or "".'),
          box: {
            type: 'object',
            description:
              'Where the figure is on its page, as fractions from the top left, with a little room around it. Ignored for a known figure.',
            properties: {
              x: { type: 'number' },
              y: { type: 'number' },
              w: { type: 'number' },
              h: { type: 'number' },
            },
            required: ['x', 'y', 'w', 'h'],
            additionalProperties: false,
          },
        },
        required: ['page', 'caption', 'finding', 'known', 'box'],
        additionalProperties: false,
      },
    },
  },
  required: ['summary', 'paper_under', 'findings', 'figures'],
  additionalProperties: false,
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const whole = (v: unknown, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : fallback;
const fraction = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;

/** The answer, if it has what is needed. */
export function parsePaperAnswer(value: unknown): PaperAnswer | null {
  if (!isRecord(value)) return null;
  const findings = (Array.isArray(value['findings']) ? value['findings'] : [])
    .filter(isRecord)
    .map((f) => ({
      text: text(f['text']),
      page: Math.max(1, whole(f['page'], 1)),
      under: text(f['under']),
      newBranch: text(f['new_branch']),
    }))
    .filter((f) => f.text !== '');
  const figures = (Array.isArray(value['figures']) ? value['figures'] : [])
    .filter(isRecord)
    .map((f) => {
      const box = isRecord(f['box']) ? f['box'] : {};
      return {
        page: Math.max(1, whole(f['page'], 1)),
        caption: text(f['caption']),
        finding: whole(f['finding'], -1),
        known: text(f['known']),
        box: {
          x: fraction(box['x']),
          y: fraction(box['y']),
          w: fraction(box['w']),
          h: fraction(box['h']),
        },
      };
    })
    .filter((f) => f.known !== '' || (f.box.w > 0.02 && f.box.h > 0.02));
  const summary = text(value['summary']);
  if (summary === '' && findings.length === 0) return null;
  return { summary, paperUnder: text(value['paper_under']), findings, figures };
}

/** A card's title, for the outline the assistant is given. */
function titleOf(item: CanvasItem): string {
  const first =
    (item.text ?? '')
      .split('\n')
      .map((l) => plainText(l.replace(/^#+\s*/, '')))
      .find((l) => l !== '') ?? '';
  const name = item.path?.split('/').pop()?.replace(/\.md$/i, '') ?? '';
  return (first || name || item.kind).slice(0, 100);
}

/** The map as the assistant sees it: each card's id, title and the cards it hangs from. */
export function mapOutline(doc: CanvasDoc): string {
  const cards = doc.items.filter((i) => i['suggested'] === undefined && i.kind !== 'image');
  if (cards.length === 0) return 'The map is empty.';
  const parents = new Map<string, string[]>();
  for (const link of doc.links) {
    if (link['suggested'] !== undefined) continue;
    parents.set(link.to, [...(parents.get(link.to) ?? []), link.from]);
  }
  return cards
    .map((c) => {
      const from = parents.get(c.id) ?? [];
      return `${c.id}: ${titleOf(c)}${from.length > 0 ? ` (under ${from.join(', ')})` : ''}`;
    })
    .join('\n');
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const GAP = 24;

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width + GAP &&
    b.x < a.x + a.width + GAP &&
    a.y < b.y + b.height + GAP &&
    b.y < a.y + a.height + GAP
  );
}

/** A free place for a card of `size` to the right of `parent`, below any already there. */
export function freeSpot(
  taken: readonly Rect[],
  parent: Rect | null,
  size: { width: number; height: number },
): { x: number; y: number } {
  const right = (r: readonly Rect[]) => Math.max(0, ...r.map((t) => t.x + t.width));
  const x = parent ? parent.x + parent.width + 80 : right(taken) + (taken.length > 0 ? 120 : 0);
  let y = parent ? parent.y : Math.min(0, ...taken.map((t) => t.y));
  for (let tries = 0; tries < 200; tries += 1) {
    const box = { x, y, ...size };
    const hit = taken.find((t) => overlaps(box, t));
    if (!hit) return { x, y };
    y = hit.y + hit.height + GAP;
  }
  return { x, y };
}

export const PAPER_SIZE = { width: 320, height: 200 };
export const FINDING_SIZE = { width: 260, height: 130 };
export const BRANCH_SIZE = { width: 200, height: 70 };
export const FIGURE_SIZE = { width: 320, height: 240 };

/**
 * The map with the paper's cards added as suggestions: faded until accepted.
 * `pdf` is the paper's file, and `title` the name to show for it.
 */
export function addPaper(
  doc: CanvasDoc,
  answer: PaperAnswer,
  pdf: string,
  title: string,
  batch: string = newId(),
): CanvasDoc {
  const items = [...doc.items];
  const links = [...doc.links];
  const known = new Map(items.map((i) => [i.id, i]));
  const real = (id: string): CanvasItem | null => {
    const item = id === '' ? undefined : known.get(id);
    return item !== undefined && item['suggested'] === undefined ? item : null;
  };
  const mark = { suggested: batch, suggestedFrom: title };
  const add = (
    item: { kind: string } & Record<string, unknown>,
    size: { width: number; height: number },
    parent: CanvasItem | null,
    label?: string,
  ): CanvasItem => {
    const spot = freeSpot(items, parent, size);
    const card: CanvasItem = { ...item, ...mark, kind: item.kind, id: newId(), ...spot, ...size };
    items.push(card);
    known.set(card.id, card);
    if (parent) {
      const link: CanvasLink = { id: newId(), from: parent.id, to: card.id, ...mark };
      if (label !== undefined && label !== '') link.label = label;
      links.push(link);
    }
    return card;
  };
  const page = (n: number) => ({ source: pdf, heading: `page=${String(n)}` });

  const paper = add(
    {
      kind: 'text',
      format: 'markdown',
      text: `**${title}**${answer.summary !== '' ? `\n\n${answer.summary}` : ''}`,
      link: pdf,
    },
    PAPER_SIZE,
    real(answer.paperUnder),
  );

  const branches = new Map<string, CanvasItem>();
  const findingCards = answer.findings.map((f) => {
    let parent = real(f.under);
    if (!parent && f.newBranch !== '') {
      const key = f.newBranch.toLowerCase();
      parent =
        branches.get(key) ??
        add({ kind: 'text', text: f.newBranch }, BRANCH_SIZE, real(answer.paperUnder) ?? paper);
      branches.set(key, parent);
    }
    return add({ kind: 'text', text: f.text, ...page(f.page) }, FINDING_SIZE, parent ?? paper);
  });

  for (const f of answer.figures) {
    const parent = findingCards[f.finding] ?? paper;
    add(
      {
        kind: 'image',
        ...(f.known !== '' ? { path: f.known } : { figureFrom: { pdf, page: f.page, box: f.box } }),
        title: f.caption,
        ...page(f.page),
      },
      FIGURE_SIZE,
      parent,
      f.caption.length > 60 ? `${f.caption.slice(0, 57).trimEnd()}…` : f.caption,
    );
  }
  return { ...doc, items, links };
}

/** Suggested cards waiting on the map: how many, and the papers they came from. */
export function waiting(doc: CanvasDoc): { count: number; from: string[] } {
  const cards = doc.items.filter((i) => i['suggested'] !== undefined);
  const from = [
    ...new Set(
      cards.map((i) => (typeof i['suggestedFrom'] === 'string' ? i['suggestedFrom'] : '')),
    ),
  ].filter(Boolean);
  return { count: cards.length, from };
}

function unmark<T extends CanvasItem | CanvasLink>(thing: T): T {
  const copy = { ...thing };
  delete copy['suggested'];
  delete copy['suggestedFrom'];
  return copy;
}

/**
 * Keeps suggested cards (`ids`, or all of them), with the arrows between
 * kept cards. `pictures` gives saved pictures for figures cut from the PDF.
 */
export function accept(
  doc: CanvasDoc,
  ids: readonly string[] | null,
  pictures: ReadonlyMap<string, string> = new Map(),
): CanvasDoc {
  const chosen = (i: CanvasItem) =>
    i['suggested'] !== undefined && (ids === null || ids.includes(i.id));
  const items = doc.items.map((i) => {
    if (!chosen(i)) return i;
    const kept = unmark(i);
    const picture = pictures.get(i.id);
    if (picture !== undefined) {
      delete kept['figureFrom'];
      kept.path = picture;
    }
    return kept;
  });
  const settled = new Set(items.filter((i) => i['suggested'] === undefined).map((i) => i.id));
  const links = doc.links.map((l) =>
    l['suggested'] !== undefined && settled.has(l.from) && settled.has(l.to) ? unmark(l) : l,
  );
  return { ...doc, items, links };
}

/** Takes suggested cards (`ids`, or all of them) off the map, with their arrows. */
export function discard(doc: CanvasDoc, ids: readonly string[] | null): CanvasDoc {
  const gone = new Set(
    doc.items
      .filter((i) => i['suggested'] !== undefined && (ids === null || ids.includes(i.id)))
      .map((i) => i.id),
  );
  return {
    ...doc,
    items: doc.items.filter((i) => !gone.has(i.id)),
    links: doc.links.filter((l) => !gone.has(l.from) && !gone.has(l.to)),
  };
}

/** Figures still to be cut from their PDF, among `ids` (or all suggested cards). */
export function figuresToCut(
  doc: CanvasDoc,
  ids: readonly string[] | null,
): { id: string; pdf: string; page: number; box: PageBox; caption: string }[] {
  return doc.items.flatMap((i) => {
    const from = i['figureFrom'];
    if (i['suggested'] === undefined || (ids !== null && !ids.includes(i.id))) return [];
    if (!isRecord(from) || typeof from['pdf'] !== 'string') return [];
    const box = isRecord(from['box']) ? from['box'] : {};
    return [
      {
        id: i.id,
        pdf: from['pdf'],
        page: Math.max(1, whole(from['page'], 1)),
        box: {
          x: fraction(box['x']),
          y: fraction(box['y']),
          w: fraction(box['w']),
          h: fraction(box['h']),
        },
        caption: typeof i['title'] === 'string' ? i['title'] : '',
      },
    ];
  });
}
