// @vitest-environment node
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import type { ModuleContext } from '@core/api';
import {
  GENE_LIST,
  GeneData,
  describeReport,
  geneFromLine,
  orthologTool,
  parseDiseases,
  parseOrthologs,
  readGeneList,
  type FlyGene,
} from './genes';
import { addAfterMention, findGenes, orthologLine } from './geneText';

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const GENES_TSV = fixture('alliance-genes-FB.tsv');
const ORTHOLOGS: unknown = JSON.parse(fixture('alliance-orthologs-Myd88.json'));
const DISEASES: unknown = JSON.parse(fixture('alliance-diseases-MYD88.json'));

/** A stream of the bytes in pieces, as a download arrives. */
function streamOf(bytes: Uint8Array, piece = 97): ReadableStream<Uint8Array> {
  let at = 0;
  return new ReadableStream({
    pull(controller) {
      if (at >= bytes.length) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(at, at + piece));
      at += piece;
    },
  });
}

describe('the fly gene list', () => {
  it('reads fly genes as the gzipped file arrives, skipping comments and the heading', async () => {
    const genes = await readGeneList(streamOf(gzipSync(Buffer.from(GENES_TSV))));
    expect(genes.find((g) => g.symbol === 'Myd88')).toEqual({
      symbol: 'Myd88',
      id: 'FB:FBgn0033402',
      name: 'Myd88',
    });
    expect(genes.map((g) => g.symbol)).toContain('Su(H)');
    expect(genes).toHaveLength(11);
    expect(geneFromLine('# comment')).toBeNull();
    expect(geneFromLine('NCBITaxon:9606\tHomo sapiens\tHGNC:1\tx\tX')).toBeNull();
  });
});

describe('orthologs and diseases from the Alliance', () => {
  it('keeps human orthologs, with methods agreeing and best both ways', () => {
    expect(parseOrthologs(ORTHOLOGS)).toEqual([
      { symbol: 'MYD88', id: 'HGNC:7562', methods: 7, of: 9, best: true, bestBack: true },
    ]);
  });

  it('gives each disease once, with how the gene is linked, only for the gene asked about', () => {
    const diseases = parseDiseases(DISEASES, 'HGNC:7562');
    expect(diseases.map((d) => d.name)).toContain('central nervous system lymphoma');
    expect(new Set(diseases.map((d) => d.id)).size).toBe(diseases.length);
    expect(diseases.find((d) => d.id === 'DOID:9256')?.relations).toEqual([
      'is marker for',
      'is implicated in',
    ]);
    expect(parseDiseases(DISEASES, 'HGNC:1')).toEqual([]);
  });
});

describe('fetching and keeping gene data', () => {
  function setup(online = true) {
    const store = new Map<string, unknown>();
    const asked: { url: string; init: RequestInit | undefined }[] = [];
    const ctx = {
      storage: {
        read: (name: string) => Promise.resolve(store.get(name) ?? null),
        write: (name: string, data: unknown) => {
          store.set(name, JSON.parse(JSON.stringify(data)));
          return Promise.resolve();
        },
      },
    } as unknown as ModuleContext;
    let now = new Date(2026, 10, 29);
    const fetcher = (url: string, init?: RequestInit) => {
      asked.push({ url, init });
      if (!online) return Promise.reject(new Error('offline'));
      if (url === GENE_LIST) {
        return Promise.resolve(new Response(streamOf(gzipSync(Buffer.from(GENES_TSV)))));
      }
      if (url.includes('/orthologs')) return Promise.resolve(Response.json(ORTHOLOGS));
      return Promise.resolve(Response.json(DISEASES));
    };
    const data = new GeneData(ctx, () => now, fetcher);
    return {
      data,
      store,
      asked,
      later: (days: number) => {
        now = new Date(now.getTime() + days * 86_400_000);
      },
    };
  }

  it('fetches the list once, then keeps it for a month', async () => {
    const { data, asked, store } = setup();
    expect((await data.gene('Myd88'))?.id).toBe('FB:FBgn0033402');
    expect(await data.gene('FBgn0033402')).toMatchObject({ symbol: 'Myd88' });
    expect(await data.gene('myd88')).toBeNull();
    expect(asked).toHaveLength(1);
    expect((store.get('genes.json') as { fetched: string }).fetched).toBe('2026-11-29');
  });

  it('sends only gene IDs, and keeps each report', async () => {
    const { data, asked, store } = setup();
    const gene = (await data.gene('Myd88')) as FlyGene;
    const report = await data.report(gene);
    expect(report.orthologs[0]?.symbol).toBe('MYD88');
    expect(report.orthologs[0]?.diseases.length).toBeGreaterThan(3);
    expect(asked.map((a) => a.url)).toEqual([
      GENE_LIST,
      'https://www.alliancegenome.org/api/gene/FB%3AFBgn0033402/orthologs?limit=100',
      'https://www.alliancegenome.org/api/disease?geneID=HGNC%3A7562&limit=100',
    ]);
    expect(asked[2]?.init?.body).toBe('["HGNC:7562"]');
    await data.report(gene);
    expect(asked).toHaveLength(3);
    expect(Object.keys(store.get('orthologs.json') as object)).toEqual(['FB:FBgn0033402']);
  });

  it('uses what it kept when offline, and says so when it has nothing', async () => {
    const first = setup();
    const gene = (await first.data.gene('Myd88')) as FlyGene;
    await first.data.report(gene);
    const kept = first.store;

    const offline = setup(false);
    for (const [k, v] of kept) offline.store.set(k, v);
    offline.later(40);
    expect((await offline.data.gene('Myd88'))?.id).toBe('FB:FBgn0033402');
    expect((await offline.data.report(gene)).orthologs[0]?.symbol).toBe('MYD88');

    await expect(setup(false).data.gene('Myd88')).rejects.toThrow('offline');
  });

  it('answers Morgan from the same data, with sources and links', async () => {
    const { data } = setup();
    const tool = orthologTool(data);
    const answer = await tool.run({ gene: 'Myd88' });
    expect(answer.text).toContain('MYD88 (HGNC:7562), 7 of 9 methods agree, best match both ways');
    expect(answer.text).toContain('https://flybase.org/reports/FBgn0033402');
    expect(answer.text).toContain('CC BY 4.0');
    expect((await tool.run({ gene: 'myd88' })).text).toContain('not a FlyBase gene symbol');
    expect(
      describeReport({
        gene: { symbol: 'x', id: 'FB:FBgn1', name: 'x' },
        orthologs: [],
        fetched: '',
      }),
    ).toContain('No human orthologue');
  });
});

describe('genes in a page', () => {
  const genes = new Map(
    [
      ['Myd88', 'FB:FBgn0033402'],
      ['Drs', 'FB:FBgn0283461'],
      ['spz', 'FB:FBgn0003495'],
      ['Su(H)', 'FB:FBgn0004837'],
      ['for', 'FB:FBgn0000721'],
      ['N', 'FB:FBgn0004647'],
      ['w', 'FB:FBgn0003996'],
      ['elav', 'FB:FBgn0260400'],
    ].map(([symbol, id]) => [symbol, { symbol, id, name: symbol }] as [string, FlyGene]),
  );
  const symbols = (text: string) => findGenes(text, genes).map((m) => m.gene.symbol);

  it('matches symbols as written, case and all', () => {
    expect(
      symbols('Myd88 knockdown lowers Drs; spz is cleaved. MYD88 and drs are not fly.'),
    ).toEqual(['Myd88', 'Drs', 'spz']);
    expect(symbols('Su(H) binds, as does Myd88.')).toEqual(['Su(H)', 'Myd88']);
  });

  it('needs code or a link for short symbols and everyday words', () => {
    expect(symbols('We looked for N flies with w eyes.')).toEqual([]);
    expect(symbols('The `for` gene and [[N]] and `w`.')).toEqual(['for', 'N', 'w']);
  });

  it('finds genes in genotypes and constructs, counting mentions', () => {
    const found = findGenes('elav-Gal4 > UAS-Myd88-RNAi; Myd88[c03881]/CyO. Myd88 again.', genes);
    expect(found.map((m) => [m.gene.symbol, m.count])).toEqual([
      ['elav', 1],
      ['Myd88', 3],
    ]);
  });
});

describe('adding an ortholog line to a page', () => {
  const myd88: FlyGene = { symbol: 'Myd88', id: 'FB:FBgn0033402', name: 'Myd88' };
  const genes = new Map([['Myd88', myd88]]);
  const report = {
    gene: myd88,
    fetched: '2026-11-29',
    orthologs: [
      {
        symbol: 'MYD88',
        id: 'HGNC:7562',
        methods: 7,
        of: 9,
        best: true,
        bestBack: true,
        diseases: ['a', 'b', 'c', 'd', 'e'].map((n) => ({
          name: `disease ${n}`,
          id: `DOID:${n}`,
          relations: [],
        })),
      },
    ],
  };
  const line = orthologLine(report);

  it('names the best ortholog, how sure, and a few diseases', () => {
    expect(line).toBe(
      'Human orthologue of Myd88: [MYD88](https://www.alliancegenome.org/gene/HGNC:7562) (7 of 9 methods agree, best match both ways), linked to disease a, disease b, disease c and 2 more.',
    );
    expect(orthologLine({ ...report, orthologs: [] })).toContain('none listed');
  });

  it('goes after the paragraph of the first mention, once', () => {
    const page = '# Plan\n\nKnock down Myd88\nin the fat body.\n\nThen Myd88 again.\n';
    const added = addAfterMention(page, myd88, genes, line);
    expect(added).toBe(
      `# Plan\n\nKnock down Myd88\nin the fat body.\n\n${line}\n\nThen Myd88 again.\n`,
    );
    expect(addAfterMention(added ?? '', myd88, genes, line)).toBeNull();
    expect(addAfterMention('# Plan\n', myd88, genes, line)).toBeNull();
  });

  it('goes after the line of a list item or heading, and at the end of a page', () => {
    expect(addAfterMention('- Myd88 RNAi\n- Drs\n', myd88, genes, line)).toBe(
      `- Myd88 RNAi\n\n${line}\n- Drs\n`,
    );
    expect(addAfterMention('Myd88 is key.', myd88, genes, line)).toBe(`Myd88 is key.\n\n${line}\n`);
  });
});
