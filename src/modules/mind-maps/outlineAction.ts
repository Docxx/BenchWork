/**
 * "Make an outline page": Morgan turns a mind map (or the branch under the
 * chosen card) and the notes its cards link to into a chapter outline: the
 * headings in a sensible order, what goes under each, and the notes and
 * references to draw on. It comes back as a suggestion for a new page.
 */
import type { AssistantActionSpec, AssistantSuggestion, ModuleContext } from '@core/api';
import { isCanvas, newId, parseCanvas, type CanvasDoc, type CanvasItem } from './canvasFile';
import { plainText } from './outline';
import { changeMap } from './paperAction';
import { layOut } from './paperToMap';

const fileName = (path: string) => path.split('/').pop() ?? path;
const folderOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
const mapName = (path: string) => fileName(path).replace(/\.canvas\.json$/i, '');

/** A card's text as one line, its first words if long. */
function cardText(item: CanvasItem): string {
  const text = plainText((item.text ?? '').replace(/^#+\s*/gm, '').replace(/\s+/g, ' '));
  const shown = text.length > 300 ? `${text.slice(0, 297).trimEnd()}…` : text;
  if (shown !== '') return shown;
  if (item.path) return fileName(item.path).replace(/\.md$/i, '');
  return typeof item['title'] === 'string' && item['title'] !== '' ? item['title'] : item.kind;
}

/** What a card points to: its page, link or PDF page. */
function cardLinks(item: CanvasItem): string[] {
  const links: string[] = [];
  if (item.kind === 'page' && item.path) links.push(item.path);
  if (typeof item['link'] === 'string' && item['link'] !== '') links.push(item['link']);
  if (typeof item['source'] === 'string' && item['source'] !== '') {
    const heading = typeof item['heading'] === 'string' ? item['heading'] : '';
    const page = /^page=(\d+)/.exec(heading)?.[1];
    links.push(page ? `${item['source']} p. ${page}` : item['source']);
  }
  return [...new Set(links)];
}

/**
 * The map as an indented tree, one card a line, with what each links to:
 * from the chosen card down, or from every card nothing points to. Suggested
 * cards and pictures are left out; a card reached twice is shown once.
 */
export function mapTree(
  doc: CanvasDoc,
  from: string | null,
  /** Whether a linked file may be named; links to others are left out. */
  readable: (path: string) => boolean = () => true,
): string {
  const cards = new Map(
    doc.items
      .filter((i) => i['suggested'] === undefined && i.kind !== 'image')
      .map((i) => [i.id, i]),
  );
  const children = new Map<string, string[]>();
  const pointedTo = new Set<string>();
  for (const link of doc.links) {
    if (link['suggested'] !== undefined || !cards.has(link.from) || !cards.has(link.to)) continue;
    children.set(link.from, [...(children.get(link.from) ?? []), link.to]);
    pointedTo.add(link.to);
  }
  const byPlace = (a: string, b: string) => {
    const x = cards.get(a);
    const y = cards.get(b);
    return (x?.y ?? 0) - (y?.y ?? 0) || (x?.x ?? 0) - (y?.x ?? 0);
  };
  const roots =
    from !== null && cards.has(from)
      ? [from]
      : [...cards.keys()].filter((id) => !pointedTo.has(id)).sort(byPlace);
  const lines: string[] = [];
  const seen = new Set<string>();
  const walk = (id: string, depth: number) => {
    const card = cards.get(id);
    if (!card || seen.has(id)) return;
    seen.add(id);
    const links = cardLinks(card).filter((l) => readable(l.replace(/ p\. \d+$/, '')));
    lines.push(
      `${'  '.repeat(depth)}- ${cardText(card)}${links.length > 0 ? ` (links: ${links.join('; ')})` : ''}`,
    );
    for (const child of [...(children.get(id) ?? [])].sort(byPlace)) walk(child, depth + 1);
  };
  for (const root of roots) walk(root, 0);
  // Cards only reached round a loop of arrows start branches of their own.
  if (from === null) for (const id of [...cards.keys()].sort(byPlace)) walk(id, 0);
  return lines.length > 0 ? lines.join('\n') : 'The map is empty.';
}

/** Keys in `[@key]` citations that the reference library does not have; null if it cannot be asked. */
async function unknownKeys(ctx: ModuleContext, markdown: string): Promise<string[] | null> {
  const keys = new Set<string>();
  for (const group of markdown.matchAll(/\[([^\]]*@[^\]]*)\]/g)) {
    for (const key of (group[1] ?? '').matchAll(/@([\w:.#$%&+?<>~/-]+)/g)) {
      const k = (key[1] ?? '').replace(/[.,;:]+$/, '');
      if (k !== '') keys.add(k);
    }
  }
  if (keys.size === 0) return [];
  const details = ctx.assistant.tools().find((t) => t.id === 'references.details');
  if (!details) return null;
  const missing: string[] = [];
  for (const key of keys) {
    const found = await details.run({ key }).catch(() => ({ text: 'No reference' }));
    if (found.text.startsWith('No reference')) missing.push(key);
  }
  return missing;
}

/** What is offered: the outline as a new page, linked on the map or not. */
export function outlineSuggestion(
  ctx: ModuleContext,
  map: string,
  under: string | null,
  title: string,
  outline: string,
  check: string[],
): AssistantSuggestion {
  const folder = folderOf(map);
  const make = () =>
    ctx.app.createPage(
      folder,
      title,
      undefined,
      { body: `${outline.trim()}\n` },
      { background: true },
    );
  return {
    preview: outline,
    check,
    choices: [
      {
        label: 'Add as a new page',
        async run() {
          return make();
        },
      },
      {
        label: 'Add as a new page, linked on the map',
        async run() {
          const page = await make();
          if (page === null) return null;
          await changeMap(ctx, map, (doc) => {
            const parent = under !== null && doc.items.some((i) => i.id === under) ? under : null;
            const card: CanvasItem = {
              id: newId(),
              kind: 'page',
              path: page,
              x: 0,
              y: 0,
              width: 260,
              height: 160,
            };
            const [placed] = layOut(doc.items, [{ item: card, parent }]);
            if (!placed) return doc;
            return {
              ...doc,
              items: [...doc.items, placed],
              links:
                parent === null
                  ? doc.links
                  : [...doc.links, { id: newId(), from: parent, to: placed.id }],
            };
          });
          return page;
        },
      },
    ],
  };
}

/** "Make an outline page" on a map: the whole map, or the branch under the one card chosen. */
export function outlineAction(ctx: ModuleContext): AssistantActionSpec {
  return {
    id: 'mind-maps.outlinePage',
    label: 'Make an outline page',
    where: 'canvas',
    shows: (target) => isCanvas(target.path),
    async ask(target) {
      const chosen = typeof target.data?.['selected'] === 'string' ? target.data['selected'] : null;
      const doc = parseCanvas(await ctx.vault.readText(target.path));
      const root = chosen !== null ? doc.items.find((i) => i.id === chosen) : undefined;
      const name = root ? cardText(root).slice(0, 80) : mapName(target.path);
      const title = `${name} outline`.replace(/[<>:"/\\|?*#^[\]]/g, ' ').trim();
      return {
        brief: root
          ? `Make an outline page from "${name}" on the map.`
          : `Make an outline page from the map "${name}".`,
        question: `Make a chapter outline from my mind map "${mapName(target.path)}"${root ? `, from the branch "${name}"` : ''}.`,
        guidance: [
          'Turn the map below into an outline for a thesis chapter or paper section: headings in the order the argument should run (which need not be the order of the map), each with one to three plain sentences on what goes there. Read the notes the cards link to, and search my notes for more where a branch is thin.',
          'Under each heading, end with a line starting "Draw on:" listing the notes to use as [[note name]] links and works from my reference library as [@key], found and checked with the reference tools. Never make up a key; leave references out if the tools are not there. Mark gaps as [to check: what is missing].',
          'Use "## " for headings and "### " for parts under them. No title heading: the page has its own. UK English, no em dashes.',
          '',
          'The map, one card a line, indented under the card it hangs from:',
          mapTree(doc, root ? root.id : null, (path) => ctx.assistant.readable(path)),
        ].join('\n'),
        answer: {
          describe: 'the outline',
          schema: {
            type: 'object',
            properties: {
              outline: { type: 'string', description: 'The outline, as Markdown.' },
            },
            required: ['outline'],
            additionalProperties: false,
          },
          async use(value) {
            const raw =
              typeof value === 'object' && value !== null
                ? (value as Record<string, unknown>)['outline']
                : null;
            const outline = typeof raw === 'string' ? raw.trim() : '';
            if (outline === '') throw new Error('The outline came back empty.');
            const missing = await unknownKeys(ctx, outline);
            const check =
              missing === null
                ? ['References is off, so the citations could not be checked against your library.']
                : missing.map((k) => `@${k} is not in your reference library`);
            return outlineSuggestion(
              ctx,
              target.path,
              root ? root.id : null,
              title,
              outline,
              check,
            );
          },
        },
      };
    },
  };
}
