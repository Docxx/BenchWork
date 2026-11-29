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

/** Space between cards in a column, and between columns. */
const ROW_GAP = 24;
const COLUMN_GAP = 90;
/** How far a block of new cards may move up or down to find room, in steps. */
const STEP = 40;

function overlaps(a: Rect, b: Rect, gap = ROW_GAP): boolean {
  return (
    a.x < b.x + b.width + gap &&
    b.x < a.x + a.width + gap &&
    a.y < b.y + b.height + gap &&
    b.y < a.y + a.height + gap
  );
}

/** A new card and the card it hangs from: an existing card's id, a new one's, or null. */
export interface Planned {
  item: CanvasItem;
  parent: string | null;
}

/**
 * Lays new cards out as tidy trees: each card's children in a column to its
 * right, in order, with the card centred beside them. Subtrees take bands
 * that do not overlap, so arrows never cross. The trees hanging from one
 * existing card go together in a block to its right, moved up or down to
 * the nearest place clear of the cards already there.
 */
export function layOut(existing: readonly CanvasItem[], planned: readonly Planned[]): CanvasItem[] {
  const fresh = new Set(planned.map((p) => p.item.id));
  const children = new Map<string, Planned[]>();
  for (const p of planned) {
    if (p.parent !== null && fresh.has(p.parent)) {
      children.set(p.parent, [...(children.get(p.parent) ?? []), p]);
    }
  }
  // Trees start at a new card whose parent is an existing card, or none.
  const groups = new Map<string | null, Planned[]>();
  for (const p of planned) {
    if (p.parent !== null && fresh.has(p.parent)) continue;
    groups.set(p.parent, [...(groups.get(p.parent) ?? []), p]);
  }

  const taken: Rect[] = existing.map((i) => ({ x: i.x, y: i.y, width: i.width, height: i.height }));
  const byId = new Map(existing.map((i) => [i.id, i]));
  const placed = new Map<string, { x: number; y: number }>();

  for (const [parentId, roots] of groups) {
    // Columns by depth: each as wide as its widest card.
    const widths: number[] = [];
    const measure = (p: Planned, depth: number) => {
      widths[depth] = Math.max(widths[depth] ?? 0, p.item.width);
      for (const child of children.get(p.item.id) ?? []) measure(child, depth + 1);
    };
    for (const root of roots) measure(root, 0);
    const columnX: number[] = [];
    widths.reduce((x, w, depth) => {
      columnX[depth] = x;
      return x + w + COLUMN_GAP;
    }, 0);

    // Rows: leaves stacked in order, each card centred on its children.
    const local = new Map<string, { x: number; y: number }>();
    let cursor = 0;
    const place = (p: Planned, depth: number): { top: number; bottom: number } => {
      const kids = children.get(p.item.id) ?? [];
      const height = p.item.height;
      const x = columnX[depth] ?? 0;
      if (kids.length === 0) {
        const y = cursor;
        cursor += height + ROW_GAP;
        local.set(p.item.id, { x, y });
        return { top: y, bottom: y + height };
      }
      const start = cursor;
      const spans = kids.map((k) => place(k, depth + 1));
      const top = spans[0]?.top ?? start;
      const bottom = spans.at(-1)?.bottom ?? start;
      const y = Math.max(start, (top + bottom) / 2 - height / 2);
      local.set(p.item.id, { x, y });
      cursor = Math.max(cursor, y + height + ROW_GAP);
      return { top: Math.min(top, y), bottom: Math.max(bottom, y + height) };
    };
    for (const root of roots) place(root, 0);
    const blockHeight = Math.max(0, cursor - ROW_GAP);

    // The block's place: right of its parent and level with it, or right of everything.
    const parent = parentId !== null ? byId.get(parentId) : undefined;
    const right = Math.max(0, ...taken.map((t) => t.x + t.width));
    const left = parent ? parent.x + parent.width + COLUMN_GAP : right + (taken.length ? 120 : 0);
    const level = parent
      ? parent.y + parent.height / 2 - blockHeight / 2
      : Math.min(0, ...taken.map((t) => t.y));
    const cards = [...local].map(([id, at]) => {
      const p = planned.find((q) => q.item.id === id);
      return { id, x: at.x, y: at.y, width: p?.item.width ?? 0, height: p?.item.height ?? 0 };
    });
    const clear = (dy: number) =>
      cards.every((c) =>
        taken.every((t) => !overlaps({ ...c, x: left + c.x, y: level + dy + c.y }, t)),
      );
    let shift = 0;
    for (let n = 0; n < 400; n += 1) {
      // 0, +1, -1, +2, -2 … steps: the nearest clear place, preferring below.
      const dy = (n % 2 === 0 ? 1 : -1) * Math.ceil(n / 2) * STEP;
      if (clear(dy)) {
        shift = dy;
        break;
      }
      shift = dy;
    }
    for (const c of cards) {
      const at = { x: Math.round(left + c.x), y: Math.round(level + shift + c.y) };
      placed.set(c.id, at);
      taken.push({ ...at, width: c.width, height: c.height });
    }
  }

  return planned.map((p) => ({ ...p.item, ...(placed.get(p.item.id) ?? { x: 0, y: 0 }) }));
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
  const known = new Map(doc.items.map((i) => [i.id, i]));
  const real = (id: string): CanvasItem | null => {
    const item = id === '' ? undefined : known.get(id);
    return item !== undefined && item['suggested'] === undefined ? item : null;
  };
  const mark = { suggested: batch, suggestedFrom: title };
  const planned: Planned[] = [];
  const links: CanvasLink[] = [];
  const add = (
    item: { kind: string } & Record<string, unknown>,
    size: { width: number; height: number },
    parent: string | null,
    label?: string,
  ): string => {
    const card: CanvasItem = {
      ...item,
      ...mark,
      kind: item.kind,
      id: newId(),
      x: 0,
      y: 0,
      ...size,
    };
    planned.push({ item: card, parent });
    if (parent !== null) {
      const link: CanvasLink = { id: newId(), from: parent, to: card.id, ...mark };
      if (label !== undefined && label !== '') link.label = label;
      links.push(link);
    }
    return card.id;
  };
  const page = (n: number) => ({ source: pdf, heading: `page=${String(n)}` });

  const paperParent = real(answer.paperUnder)?.id ?? null;
  const paper = add(
    {
      kind: 'text',
      format: 'markdown',
      text: `**${title}**${answer.summary !== '' ? `\n\n${answer.summary}` : ''}`,
      link: pdf,
    },
    PAPER_SIZE,
    paperParent,
  );

  // New branches hang from the paper, so everything new stays together.
  const branches = new Map<string, string>();
  const findingCards = answer.findings.map((f) => {
    let parent = real(f.under)?.id ?? null;
    if (parent === null && f.newBranch !== '') {
      const key = f.newBranch.toLowerCase();
      parent = branches.get(key) ?? add({ kind: 'text', text: f.newBranch }, BRANCH_SIZE, paper);
      branches.set(key, parent);
    }
    return add({ kind: 'text', text: f.text, ...page(f.page) }, FINDING_SIZE, parent ?? paper);
  });

  for (const f of answer.figures) {
    add(
      {
        kind: 'image',
        ...(f.known !== '' ? { path: f.known } : { figureFrom: { pdf, page: f.page, box: f.box } }),
        title: f.caption,
        ...page(f.page),
      },
      FIGURE_SIZE,
      findingCards[f.finding] ?? paper,
      f.caption.length > 60 ? `${f.caption.slice(0, 57).trimEnd()}…` : f.caption,
    );
  }
  return {
    ...doc,
    items: [...doc.items, ...layOut(doc.items, planned)],
    links: [...doc.links, ...links],
  };
}

export const IDEA_SIZE = { width: 240, height: 110 };

/**
 * The map with new cards suggested under one card, such as branches from
 * the person's notes, each linking to the note it came from.
 */
export function addCards(
  doc: CanvasDoc,
  parent: string,
  cards: readonly { text: string; link: string }[],
  from: string,
  batch: string = newId(),
): CanvasDoc {
  const mark = { suggested: batch, suggestedFrom: from };
  const under = doc.items.some((i) => i.id === parent) ? parent : null;
  const planned: Planned[] = cards.map((c) => ({
    item: {
      ...mark,
      id: newId(),
      kind: 'text',
      text: c.text,
      ...(c.link !== '' ? { link: c.link } : {}),
      x: 0,
      y: 0,
      ...IDEA_SIZE,
    },
    parent: under,
  }));
  const links: CanvasLink[] =
    under === null
      ? []
      : planned.map((p) => ({ id: newId(), from: under, to: p.item.id, ...mark }));
  return {
    ...doc,
    items: [...doc.items, ...layOut(doc.items, planned)],
    links: [...doc.links, ...links],
  };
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
