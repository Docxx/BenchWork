import { useEffect, useState } from 'react';
import type { ModuleContext } from '@core/api';
import { allianceUrl, flyBaseUrl, type FlyGene, type GeneData, type GeneReport } from './genes';
import { addAfterMention, findGenes, orthologLine, type GeneMention } from './geneText';

type Genes = ReadonlyMap<string, FlyGene>;

/** How sure the match is, in words. */
function matchWords(methods: number, of: number, best: boolean, back: boolean): string {
  const both = best && back ? ', best match both ways' : best ? ', best match' : '';
  return `${String(methods)} of ${String(of)} methods${both}`;
}

function GeneDetails({
  ctx,
  data,
  genes,
  page,
  gene,
}: {
  ctx: ModuleContext;
  data: GeneData;
  genes: Genes;
  page: string;
  gene: FlyGene;
}) {
  const [report, setReport] = useState<GeneReport | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState<string | null>(null);
  const [added, setAdded] = useState(false);
  useEffect(() => {
    let live = true;
    data.report(gene).then(
      (r) => {
        if (live) setReport(r);
      },
      (e: unknown) => {
        if (live) setError(e instanceof Error ? e.message : String(e));
      },
    );
    return () => {
      live = false;
    };
  }, [data, gene]);

  const link = (url: string, label: string) => (
    <button
      type="button"
      className="gene-link"
      onClick={() => {
        void ctx.web.open(url);
      }}
    >
      {label}
    </button>
  );

  if (error)
    return (
      <p className="hint" role="alert">
        The orthologues could not be fetched. {error} Check the internet connection and try again.
      </p>
    );
  if (!report) return <p className="hint">Looking up orthologues…</p>;
  return (
    <div className="gene-details">
      <p className="hint">
        {gene.name !== gene.symbol ? `${gene.name}. ` : ''}
        {link(flyBaseUrl(gene.id), 'FlyBase')}
      </p>
      {report.orthologs.length === 0 ? (
        <p className="hint">No human orthologue is listed.</p>
      ) : (
        <ul className="gene-orthologs">
          {report.orthologs.map((o) => (
            <li key={o.id}>
              <strong>{o.symbol}</strong>{' '}
              <span className="hint">{matchWords(o.methods, o.of, o.best, o.bestBack)}</span>{' '}
              {link(allianceUrl(o.id), 'Alliance')}
              {o.diseases.length > 0 && (
                <details>
                  <summary>
                    {o.diseases.length} disease{o.diseases.length === 1 ? '' : 's'}
                  </summary>
                  <ul>
                    {o.diseases.map((d) => (
                      <li key={d.id}>
                        {d.name} <span className="hint">({d.relations.join(', ')})</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {added ? (
        <p className="hint" role="status">
          Added under the first mention.
        </p>
      ) : adding === null ? (
        <button
          type="button"
          className="quiet"
          onClick={() => {
            setAdding(orthologLine(report));
          }}
        >
          Add to page
        </button>
      ) : (
        <div className="gene-suggestion" role="region" aria-label="Line to add">
          <p>{adding.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')}</p>
          <span className="gene-suggestion-buttons">
            <button
              type="button"
              onClick={() => {
                const line = adding;
                void ctx.app
                  .changePage(page, (text) => addAfterMention(text, gene, genes, line) ?? text)
                  .then(() => {
                    setAdding(null);
                    setAdded(true);
                  })
                  .catch((e: unknown) => {
                    ctx.app.notify(e instanceof Error ? e.message : String(e));
                  });
              }}
            >
              Add
            </button>
            <button
              type="button"
              className="quiet"
              onClick={() => {
                setAdding(null);
              }}
            >
              Cancel
            </button>
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * The fly genes on the open page, each with its human orthologues and their
 * diseases when opened. Changes no file unless "Add to page" is chosen.
 */
export function GenesWidget({
  ctx,
  data,
  page,
}: {
  ctx: ModuleContext;
  data: GeneData;
  page: string | null;
}) {
  const [genes, setGenes] = useState<Genes | null>(null);
  const [error, setError] = useState('');
  const [found, setFound] = useState<GeneMention[]>([]);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    data.symbols().then(
      (g) => {
        if (live) setGenes(g);
      },
      (e: unknown) => {
        if (live) setError(e instanceof Error ? e.message : String(e));
      },
    );
    return () => {
      live = false;
    };
  }, [data]);

  useEffect(() => {
    if (genes === null || page === null || !page.toLowerCase().endsWith('.md')) return;
    let live = true;
    const read = () => {
      void ctx.vault.readText(page).then(
        (text) => {
          if (live) setFound(findGenes(text, genes));
        },
        () => {
          if (live) setFound([]);
        },
      );
    };
    read();
    const stop = ctx.vault.watch((change) => {
      if (change.paths.includes(page)) read();
    });
    return () => {
      live = false;
      stop.dispose();
    };
  }, [ctx, genes, page]);

  if (error)
    return (
      <p className="hint" role="alert">
        The fly gene list could not be fetched. {error} It is fetched once, then kept.
      </p>
    );
  if (genes === null) return <p className="hint">Getting the fly gene list…</p>;
  if (page === null || !page.toLowerCase().endsWith('.md'))
    return <p className="hint">Open a page to see the fly genes in it.</p>;
  return (
    <div className="genes-widget">
      {found.length === 0 ? (
        <p className="hint">
          No fly genes on this page. Symbols count as written, such as Myd88; short ones such as Tl
          in code or a link.
        </p>
      ) : (
        <ul className="genes-list">
          {found.map((m) => (
            <li key={m.gene.id}>
              <button
                type="button"
                className="gene-name"
                aria-expanded={open === m.gene.id}
                onClick={() => {
                  setOpen(open === m.gene.id ? null : m.gene.id);
                }}
              >
                {m.gene.symbol}
                {m.count > 1 && <span className="hint"> ×{m.count}</span>}
              </button>
              {open === m.gene.id && (
                <GeneDetails ctx={ctx} data={data} genes={genes} page={page} gene={m.gene} />
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="hint genes-credit">
        From the Alliance of Genome Resources and FlyBase, CC BY 4.0. Only gene IDs are sent.
      </p>
    </div>
  );
}
