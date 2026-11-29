/**
 * Fly genes and their human orthologs, from the Alliance of Genome
 * Resources (data CC BY 4.0, orthology from DIOPT's methods):
 *
 * - the fly gene list (symbol, FlyBase ID, name) from the Alliance's
 *   download of FlyBase genes, read line by line as it arrives;
 * - for one gene, its human orthologs with how many methods agree and
 *   whether each is the best match both ways, and the diseases linked to
 *   each human gene.
 *
 * Both are kept in Fly room's own storage and refreshed after 30 days; with
 * no internet the copy kept is used. Only gene IDs are ever sent, never note
 * text. The genetics are data, not the model's memory.
 */
import type { AssistantToolSpec, ModuleContext } from '@core/api';

export const ALLIANCE = 'https://www.alliancegenome.org';
export const GENE_LIST = `${ALLIANCE}/download/GENE_TSV_FB.tsv.gz`;
const HUMAN = 'NCBITaxon:9606';
const FLY = 'NCBITaxon:7227';
/** Days before kept data is fetched again. */
export const REFRESH_DAYS = 30;
const TIMEOUT_MS = 30_000;

export interface FlyGene {
  symbol: string;
  /** Such as `FB:FBgn0033402`. */
  id: string;
  name: string;
}

export interface Disease {
  name: string;
  /** Disease Ontology ID, such as `DOID:612`. */
  id: string;
  /** How the gene is linked, such as `is implicated in`. */
  relations: string[];
}

export interface Ortholog {
  symbol: string;
  /** Such as `HGNC:7562`. */
  id: string;
  /** Prediction methods that agree. */
  methods: number;
  /** Methods that were asked. */
  of: number;
  /** Best match from the fly gene. */
  best: boolean;
  /** And the fly gene is its best match back. */
  bestBack: boolean;
  diseases: Disease[];
}

export interface GeneReport {
  gene: FlyGene;
  orthologs: Ortholog[];
  /** `YYYY-MM-DD` it was fetched. */
  fetched: string;
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** A line of the gene list, or null for comments, the heading and other species. */
export function geneFromLine(line: string): FlyGene | null {
  if (line.startsWith('#') || line.trim() === '') return null;
  const cols = line.split('\t');
  if (cols[0] !== FLY) return null;
  const id = cols[2] ?? '';
  const symbol = cols[4] ?? '';
  if (!id.startsWith('FB:FBgn') || symbol === '') return null;
  return { id, symbol, name: cols[3] ?? '' };
}

/** Reads the gene list's lines as they come, so the whole file is never held at once. */
export async function readGeneList(body: ReadableStream<Uint8Array>): Promise<FlyGene[]> {
  const genes: FlyGene[] = [];
  // The DOM types want an ArrayBuffer-backed stream; any bytes will do.
  const gunzip = new DecompressionStream('gzip') as unknown as ReadableWritablePair<
    Uint8Array,
    Uint8Array
  >;
  const reader = body.pipeThrough(gunzip).getReader();
  const decoder = new TextDecoder();
  let rest = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const lines = (rest + decoder.decode(value, { stream: true })).split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) {
      const gene = geneFromLine(line.replace(/\r$/, ''));
      if (gene) genes.push(gene);
    }
  }
  const last = geneFromLine(rest + decoder.decode());
  if (last) genes.push(last);
  return genes;
}

/** Human orthologs from the Alliance's orthology answer, best first. */
export function parseOrthologs(answer: unknown): Omit<Ortholog, 'diseases'>[] {
  return list(obj(answer)['results'])
    .map((r) => obj(obj(r)['geneToGeneOrthologyGenerated']))
    .filter((g) => text(obj(obj(g['objectGene'])['taxon'])['curie']) === HUMAN)
    .map((g) => {
      const human = obj(g['objectGene']);
      const matched = list(g['predictionMethodsMatched']).length;
      return {
        symbol: text(obj(human['geneSymbol'])['displayText']),
        id: text(human['primaryExternalId']),
        methods: matched,
        of: matched + list(g['predictionMethodsNotMatched']).length,
        best: text(obj(g['isBestScore'])['name']) === 'Yes',
        bestBack: text(obj(g['isBestScoreReverse'])['name']) === 'Yes',
      };
    })
    .filter((o) => o.id !== '' && o.symbol !== '')
    .sort(
      (a, b) =>
        Number(b.best && b.bestBack) - Number(a.best && a.bestBack) ||
        b.methods - a.methods ||
        a.symbol.localeCompare(b.symbol),
    );
}

/** One gene's diseases from the Alliance's disease answer, each once, by name. */
export function parseDiseases(answer: unknown, geneId: string): Disease[] {
  const byId = new Map<string, Disease>();
  for (const r of list(obj(answer)['results'])) {
    const row = obj(r);
    if (text(obj(row['subject'])['primaryExternalId']) !== geneId) continue;
    const disease = obj(row['object']);
    const id = text(disease['curie']);
    const name = text(disease['name']);
    if (id === '' || name === '') continue;
    const relation = text(obj(row['relation'])['name']).replace(/_/g, ' ');
    const found = byId.get(id) ?? { id, name, relations: [] };
    if (relation !== '' && !found.relations.includes(relation)) found.relations.push(relation);
    byId.set(id, found);
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export const flyBaseUrl = (id: string) => `https://flybase.org/reports/${id.replace(/^FB:/, '')}`;
export const allianceUrl = (id: string) => `${ALLIANCE}/gene/${id}`;

/** A gene report as plain text, for Morgan. */
export function describeReport(report: GeneReport): string {
  const { gene } = report;
  const head = `${gene.symbol} (${gene.name}, ${gene.id}): ${flyBaseUrl(gene.id)}`;
  if (report.orthologs.length === 0) return `${head}\nNo human orthologue is listed.`;
  return [
    head,
    ...report.orthologs.map((o) => {
      const match = o.best && o.bestBack ? ', best match both ways' : o.best ? ', best match' : '';
      const diseases =
        o.diseases.length === 0
          ? 'no disease linked'
          : `diseases: ${o.diseases.map((d) => `${d.name} (${d.relations.join(', ')})`).join('; ')}`;
      return `- ${o.symbol} (${o.id}), ${String(o.methods)} of ${String(o.of)} methods agree${match}; ${diseases}. ${allianceUrl(o.id)}`;
    }),
    `Fetched ${report.fetched} from the Alliance of Genome Resources (orthology from DIOPT methods), CC BY 4.0.`,
  ].join('\n');
}

const dayOf = (d: Date) =>
  `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ageInDays = (from: string, now: Date) =>
  (now.getTime() - new Date(`${from}T12:00:00`).getTime()) / 86_400_000;

interface KeptGenes {
  fetched: string;
  /** Symbol, ID, name. */
  genes: [string, string, string][];
}

/** The gene list and reports, fetched when needed and kept in Fly room's storage. */
export class GeneData {
  private genes: Map<string, FlyGene> | null = null;
  private loading: Promise<Map<string, FlyGene>> | null = null;
  private reports: Record<string, GeneReport> | null = null;

  constructor(
    private readonly ctx: ModuleContext,
    private readonly now: () => Date = () => new Date(),
    private readonly fetcher: (url: string, init?: RequestInit) => Promise<Response> = (u, i) =>
      ctx.web.fetch(u, i),
  ) {}

  private async get(url: string, init?: RequestInit): Promise<Response> {
    const response = await this.fetcher(url, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (!response.ok)
      throw new Error(`The Alliance answered with an error (${String(response.status)}).`);
    return response;
  }

  /** Every fly gene by symbol: the kept copy, fetched again when old or missing. */
  symbols(): Promise<Map<string, FlyGene>> {
    if (this.genes) return Promise.resolve(this.genes);
    this.loading ??= this.loadSymbols().finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  private async loadSymbols(): Promise<Map<string, FlyGene>> {
    const kept = await this.ctx.storage.read<KeptGenes>('genes.json').catch(() => null);
    const fresh = kept !== null && ageInDays(kept.fetched, this.now()) < REFRESH_DAYS;
    let rows = kept?.genes ?? [];
    if (!fresh) {
      try {
        const response = await this.get(GENE_LIST);
        if (!response.body) throw new Error('The gene list came back empty.');
        const genes = await readGeneList(response.body);
        if (genes.length === 0) throw new Error('The gene list came back empty.');
        rows = genes.map((g) => [g.symbol, g.id, g.name]);
        await this.ctx.storage.write('genes.json', {
          fetched: dayOf(this.now()),
          genes: rows,
        } satisfies KeptGenes);
      } catch (error) {
        // Offline or the site is down: the kept copy will do.
        if (rows.length === 0) throw error;
      }
    }
    this.genes = new Map(rows.map(([symbol, id, name]) => [symbol, { symbol, id, name }]));
    return this.genes;
  }

  /** A gene by its symbol (as written) or FlyBase ID; null if there is none. */
  async gene(symbolOrId: string): Promise<FlyGene | null> {
    const wanted = symbolOrId.trim();
    const genes = await this.symbols();
    const bySymbol = genes.get(wanted);
    if (bySymbol) return bySymbol;
    const id = /^FBgn\d+$/i.test(wanted) ? `FB:${wanted}` : wanted;
    for (const g of genes.values()) if (g.id.toLowerCase() === id.toLowerCase()) return g;
    return null;
  }

  /** A gene's human orthologs and their diseases: kept, or fetched when old or missing. */
  async report(gene: FlyGene): Promise<GeneReport> {
    this.reports ??=
      (await this.ctx.storage
        .read<Record<string, GeneReport>>('orthologs.json')
        .catch(() => null)) ?? {};
    const kept = this.reports[gene.id];
    if (kept && ageInDays(kept.fetched, this.now()) < REFRESH_DAYS) return kept;
    try {
      const report = await this.fetchReport(gene);
      this.reports = { ...this.reports, [gene.id]: report };
      await this.ctx.storage.write('orthologs.json', this.reports);
      return report;
    } catch (error) {
      if (kept) return kept;
      throw error;
    }
  }

  private async fetchReport(gene: FlyGene): Promise<GeneReport> {
    const answer: unknown = await (
      await this.get(`${ALLIANCE}/api/gene/${encodeURIComponent(gene.id)}/orthologs?limit=100`)
    ).json();
    const found = parseOrthologs(answer).slice(0, 5);
    const orthologs: Ortholog[] = [];
    for (const o of found) {
      const diseases: unknown = await (
        await this.get(`${ALLIANCE}/api/disease?geneID=${encodeURIComponent(o.id)}&limit=100`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify([o.id]),
        })
      ).json();
      orthologs.push({ ...o, diseases: parseDiseases(diseases, o.id) });
    }
    return { gene, orthologs, fetched: dayOf(this.now()) };
  }
}

/** Morgan's tool: a fly gene's human orthologs and their diseases, from the Alliance. */
export function orthologTool(data: GeneData): AssistantToolSpec {
  return {
    id: 'flyroom.orthologs',
    title: 'Human orthologs of a fly gene',
    description:
      "Gives a fly gene's human orthologs from the Alliance of Genome Resources (DIOPT-based): how many prediction methods agree, whether each is the best match both ways, and the human diseases linked to each, with links to FlyBase and the Alliance. Use it rather than memory for orthologs and disease links. Give the FlyBase symbol exactly as written (case matters), such as Myd88, or a FlyBase ID.",
    input: {
      gene: {
        type: 'string',
        description: 'The FlyBase gene symbol, such as Myd88, or an FBgn ID.',
      },
    },
    required: ['gene'],
    async run(input) {
      const wanted = text(input['gene']).trim();
      if (wanted === '') return { text: 'Name a fly gene.' };
      const gene = await data.gene(wanted);
      if (!gene) {
        return {
          text: `${wanted} is not a FlyBase gene symbol. Symbols are case sensitive, such as Myd88 or spz.`,
        };
      }
      return { text: describeReport(await data.report(gene)) };
    },
  };
}
