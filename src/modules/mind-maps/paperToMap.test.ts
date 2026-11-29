// @vitest-environment node
import type { CanvasDoc } from './canvasFile';
import {
  PAPER_SCHEMA,
  accept,
  addPaper,
  discard,
  figuresToCut,
  freeSpot,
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

  it('places a card beside its parent, clear of the cards already there', () => {
    const taken = [
      { x: 0, y: 0, width: 200, height: 100 },
      { x: 280, y: 0, width: 200, height: 100 },
    ];
    expect(freeSpot(taken, taken[0] ?? null, { width: 200, height: 100 })).toEqual({
      x: 280,
      y: 124,
    });
    expect(freeSpot([], null, { width: 10, height: 10 })).toEqual({ x: 0, y: 0 });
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
