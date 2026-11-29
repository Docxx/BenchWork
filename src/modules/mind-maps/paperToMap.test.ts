// @vitest-environment node
import type { CanvasDoc } from './canvasFile';
import {
  PAPER_SCHEMA,
  accept,
  addPaper,
  discard,
  figuresToCut,
  layOut,
  mapOutline,
  parsePaperAnswer,
  waiting,
} from './paperToMap';

const MAP: CanvasDoc = {
  version: 1,
  items: [
    { id: 'root', kind: 'text', text: '# Immunity in flies', x: 0, y: 0, width: 220, height: 120 },
    { id: 'toll', kind: 'text', text: 'Toll pathway', x: 400, y: 0, width: 220, height: 120 },
    { id: 'pic', kind: 'image', path: 'a.png', x: 0, y: 400, width: 100, height: 100 },
  ],
  links: [{ id: 'l1', from: 'root', to: 'toll' }],
};

const ANSWER = {
  summary: 'Drs-GFP reports Toll activity in the fat body.',
  paper_under: 'toll',
  findings: [
    { text: 'Drs-GFP rises after infection.', page: 3, under: 'toll', new_branch: '' },
    { text: 'Imd is not needed.', page: 5, under: 'nope', new_branch: 'Other pathways' },
    { text: 'Spätzle is needed.', page: 6, under: '', new_branch: '' },
  ],
  figures: [
    {
      page: 3,
      caption: 'Fig. 2: Drs-GFP',
      finding: 0,
      known: '',
      box: { x: 0.1, y: 0.2, w: 0.5, h: 0.3 },
    },
    {
      page: 4,
      caption: 'Fig. 3',
      finding: 9,
      known: 'attachments/Figures/f3.png',
      box: { x: 0, y: 0, w: 0, h: 0 },
    },
    { page: 4, caption: 'Too small', finding: 0, known: '', box: { x: 0, y: 0, w: 0.01, h: 0.01 } },
  ],
};

function overlaps(doc: CanvasDoc): boolean {
  return doc.items.some((a, i) =>
    doc.items.some(
      (b, j) =>
        i < j &&
        a.x < b.x + b.width &&
        b.x < a.x + a.width &&
        a.y < b.y + b.height &&
        b.y < a.y + a.height,
    ),
  );
}

/** How many pairs of arrows cross, drawn between card centres. */
function crossings(doc: CanvasDoc): number {
  const centre = new Map(doc.items.map((i) => [i.id, [i.x + i.width / 2, i.y + i.height / 2]]));
  const segs = doc.links.flatMap((l) => {
    const p = centre.get(l.from);
    const q = centre.get(l.to);
    return p && q ? [{ p, q, ends: [l.from, l.to] }] : [];
  });
  const side = (a: number[], b: number[], c: number[]) =>
    Math.sign(
      ((b[0] ?? 0) - (a[0] ?? 0)) * ((c[1] ?? 0) - (a[1] ?? 0)) -
        ((b[1] ?? 0) - (a[1] ?? 0)) * ((c[0] ?? 0) - (a[0] ?? 0)),
    );
  let count = 0;
  segs.forEach((s, i) => {
    segs.slice(i + 1).forEach((t) => {
      if (s.ends.some((e) => t.ends.includes(e))) return;
      if (
        side(s.p, s.q, t.p) * side(s.p, s.q, t.q) < 0 &&
        side(t.p, t.q, s.p) * side(t.p, t.q, s.q) < 0
      )
        count += 1;
    });
  });
  return count;
}

describe('a paper on a mind map', () => {
  it('asks for an answer whose every object is closed, as strict tools need', () => {
    const closed = (schema: unknown): boolean => {
      if (typeof schema !== 'object' || schema === null) return true;
      const s = schema as Record<string, unknown>;
      if (s['type'] === 'object' && s['additionalProperties'] !== false) return false;
      return Object.values(s).every(closed);
    };
    expect(closed(PAPER_SCHEMA)).toBe(true);
  });

  it('gives the assistant each card with its id and what it is under', () => {
    expect(mapOutline(MAP)).toBe('root: Immunity in flies\ntoll: Toll pathway (under root)');
    expect(mapOutline({ version: 1, items: [], links: [] })).toBe('The map is empty.');
  });

  it('reads the answer, dropping figures too small to be real', () => {
    const answer = parsePaperAnswer(ANSWER);
    expect(answer?.findings).toHaveLength(3);
    expect(answer?.figures.map((f) => f.caption)).toEqual(['Fig. 2: Drs-GFP', 'Fig. 3']);
    expect(parsePaperAnswer({ summary: '', findings: [] })).toBeNull();
  });

  it('lays new cards out as a tree to the right of their card, clear of the rest', () => {
    const card = (id: string, height = 100) => ({
      id,
      kind: 'text',
      x: 0,
      y: 0,
      width: 200,
      height,
    });
    const existing = [
      { ...card('root'), x: 0, y: 0 },
      { ...card('other'), x: 290, y: -40 },
    ];
    const items = layOut(existing, [
      { item: card('a'), parent: 'root' },
      { item: card('a1'), parent: 'a' },
      { item: card('a2', 200), parent: 'a' },
      { item: card('b'), parent: 'root' },
    ]);
    const at = new Map(items.map((i) => [i.id, i]));
    const a = at.get('a');
    const a1 = at.get('a1');
    const a2 = at.get('a2');
    const b = at.get('b');
    if (!a || !a1 || !a2 || !b) throw new Error('missing');
    // Children sit in a column to the right of their card, in order, and the card is centred on them.
    expect(a1.x).toBeGreaterThan(a.x + a.width);
    expect(a2.x).toBe(a1.x);
    expect(a1.y).toBeLessThan(a2.y);
    expect(a.y + a.height / 2).toBeCloseTo((a1.y + a2.y + a2.height) / 2, 0);
    // The second tree comes below the first, and nothing lands on the card already there.
    expect(b.y).toBeGreaterThan(a2.y + a2.height);
    expect(overlaps({ version: 1, items: [...existing, ...items], links: [] })).toBe(false);
  });

  it('adds the paper, findings and figures as suggestions under the right cards', () => {
    const answer = parsePaperAnswer(ANSWER);
    if (!answer) throw new Error('no answer');
    const doc = addPaper(MAP, answer, 'Papers/Drs.pdf', 'Drs paper', 'b1');
    const added = doc.items.filter((i) => i['suggested'] === 'b1');
    // A paper card, a new branch, three findings and two figures.
    expect(added).toHaveLength(7);
    expect(overlaps(doc)).toBe(false);
    const paper = added.find((i) => i.text?.startsWith('**Drs paper**'));
    expect(paper).toMatchObject({ link: 'Papers/Drs.pdf', format: 'markdown' });
    const parentOf = (text: string) => {
      const card = added.find((i) => i.text === text);
      return doc.links.find((l) => l.to === card?.id)?.from;
    };
    expect(parentOf('Drs-GFP rises after infection.')).toBe('toll');
    const branch = added.find((i) => i.text === 'Other pathways');
    expect(parentOf('Imd is not needed.')).toBe(branch?.id);
    // A new branch hangs from the paper, so what is new stays together.
    expect(parentOf('Other pathways')).toBe(paper?.id);
    expect(crossings(doc)).toBe(0);
    expect(parentOf('Spätzle is needed.')).toBe(paper?.id);
    expect(added.find((i) => i.text === 'Spätzle is needed.')).toMatchObject({
      source: 'Papers/Drs.pdf',
      heading: 'page=6',
    });
    const figure = added.find((i) => i['title'] === 'Fig. 2: Drs-GFP');
    expect(figure?.['figureFrom']).toEqual({
      pdf: 'Papers/Drs.pdf',
      page: 3,
      box: { x: 0.1, y: 0.2, w: 0.5, h: 0.3 },
    });
    expect(added.find((i) => i['title'] === 'Fig. 3')?.path).toBe('attachments/Figures/f3.png');
    expect(waiting(doc)).toEqual({ count: 7, from: ['Drs paper'] });
    // The original cards are untouched.
    expect(doc.items.slice(0, 3)).toEqual(MAP.items);
  });

  it('keeps or removes suggestions, one or all, saving cut figures', () => {
    const answer = parsePaperAnswer(ANSWER);
    if (!answer) throw new Error('no answer');
    const doc = addPaper(MAP, answer, 'Papers/Drs.pdf', 'Drs paper', 'b1');
    const cuts = figuresToCut(doc, null);
    expect(cuts).toHaveLength(1);
    const cut = cuts[0];
    if (!cut) throw new Error('no figure');

    const kept = accept(doc, null, new Map([[cut.id, 'attachments/Figures/new.png']]));
    expect(waiting(kept).count).toBe(0);
    expect(kept.links.some((l) => l['suggested'] !== undefined)).toBe(false);
    const figure = kept.items.find((i) => i.id === cut.id);
    expect(figure?.path).toBe('attachments/Figures/new.png');
    expect(figure?.['figureFrom']).toBeUndefined();

    // Keeping one finding keeps its arrow only once both ends are kept.
    const finding = doc.items.find((i) => i.text === 'Drs-GFP rises after infection.');
    const one = accept(doc, [finding?.id ?? '']);
    expect(waiting(one).count).toBe(6);
    expect(one.links.find((l) => l.to === finding?.id)?.['suggested']).toBeUndefined();

    const gone = discard(doc, null);
    expect(gone.items).toEqual(MAP.items);
    expect(gone.links).toEqual(MAP.links);
  });
});
