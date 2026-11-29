/**
 * Which words in a page are fly genes: FlyBase symbols as written, case
 * and all, so `Myd88`, `Drs` and `spz` match but ordinary words do not.
 * Short symbols and those that are also everyday words (`for`, `N`, `w`)
 * count only in code (`` `for` ``) or a link (`[[for]]`). Genes inside
 * genotypes and constructs count too: `UAS-Myd88-RNAi`, `Myd88[c03881]`.
 */
import { allianceUrl, type FlyGene, type GeneReport } from './genes';

/** Everyday English words that are also fly gene symbols, and so need code or a link. */
const EVERYDAY = new Set(
  (
    'a about above act add after again age ago air all also am an and any are arm art as ash at ' +
    'away back bad bag ball bar bark be bed been bell best big bin bit black blue boat body bone ' +
    'book both box boy brat bud but by cad cake call came can cap car cat cell cut dad day did ' +
    'die dig dim do dog done door dot down dry dumb dye each ear easy eat egg end eve even ever ' +
    'eye fan far fat feel few fig fin fit fix fly for form fox from fun fur gap gas get go god ' +
    'got gum gut had hairy half ham has hat have he hen her here hid him hip his hit hold hop hot ' +
    'how hub hug if in ink into is it its jam jar jet job jog just key kid kin kit lag lap last ' +
    'late law lay led leg let lid lie lip lit log long lost lot low mad made make man map mask ' +
    'may me men met mid mind mix mob mop more most mud mug must my nab nap net new no nod nor ' +
    'not now nub nut oak odd of off oil old on one or our out over own pad pan par pat paw pay ' +
    'pen per pet pie pig pin pit pod pop pot pub pull put rag ram ran rap rat raw red rib rid rig ' +
    'rim rip rod rot row rub rug run sad sag sat saw say sea see set she shy sin sip sit six ski ' +
    'sky slow so sob son sop spin spot sty sum sun tab tag tan tap tar tea ten the tie tin tip ' +
    'to toe ton too top toy try tub tug two up us use van vat vet via war was wax way we web wet ' +
    'who why wig win wit with yak yam yes yet you zip'
  ).split(' '),
);

export interface GeneMention {
  gene: FlyGene;
  /** Where it is first written in the text. */
  at: number;
  /** How many times it is written. */
  count: number;
}

/** Parts of a page where any symbol counts: code spans and `[[links]]`. */
function markedSpans(text: string): [number, number][] {
  const spans: [number, number][] = [];
  for (const m of text.matchAll(/`[^`\n]+`|\[\[[^\]\n]+\]\]/g)) {
    spans.push([m.index, m.index + m[0].length]);
  }
  return spans;
}

/** A word as a gene, trimming what may hang off it: brackets, allele names, punctuation. */
function candidates(word: string): string[] {
  const out = [word];
  // An allele after the gene: Myd88[c03881], or a superscript-style ^.
  const bare = word.replace(/[[^].*$/, '');
  if (bare !== word) out.push(bare);
  // Constructs and genotypes: UAS-Myd88-RNAi, elav-Gal4.
  if (bare.includes('-')) out.push(...bare.split('-'));
  return out;
}

/** The fly genes written in `text`, in the order they first appear. */
export function findGenes(text: string, genes: ReadonlyMap<string, FlyGene>): GeneMention[] {
  const spans = markedSpans(text);
  const marked = (at: number) => spans.some(([a, b]) => at >= a && at < b);
  const found = new Map<string, GeneMention>();
  // Symbols may hold brackets, colons and dashes: Su(H), E(spl)m3-HLH.
  for (const m of text.matchAll(/[A-Za-z0-9][\w()\-:.[\]^]*/g)) {
    // Punctuation after a word, and a bracket it did not open, are not part of it.
    let word = m[0].replace(/[.:]+$/, '');
    while (
      word.endsWith(')') &&
      (word.match(/\(/g) ?? []).length < (word.match(/\)/g) ?? []).length
    )
      word = word.slice(0, -1);
    while (word.endsWith(']') && !word.includes('[')) word = word.slice(0, -1);
    for (const candidate of candidates(word)) {
      const gene = genes.get(candidate);
      if (!gene) continue;
      const loose = candidate.length < 3 || EVERYDAY.has(candidate.toLowerCase());
      if (loose && !marked(m.index)) continue;
      const seen = found.get(gene.id);
      if (seen) seen.count += 1;
      else found.set(gene.id, { gene, at: m.index, count: 1 });
      break;
    }
  }
  return [...found.values()].sort((a, b) => a.at - b.at);
}

/** At most this many diseases are named in a page's ortholog line. */
const DISEASES_SHOWN = 3;

/**
 * A short line for the page: "Human orthologue of Myd88: MYD88 (7 of 9
 * methods agree, best match both ways), linked to colorectal cancer, ..."
 */
export function orthologLine(report: GeneReport): string {
  const { gene } = report;
  const best = report.orthologs[0];
  if (!best)
    return `Human orthologue of ${gene.symbol}: none listed (Alliance of Genome Resources).`;
  const match =
    best.best && best.bestBack ? ', best match both ways' : best.best ? ', best match' : '';
  const names = best.diseases.map((d) => d.name);
  const diseases =
    names.length === 0
      ? ''
      : `, linked to ${names.slice(0, DISEASES_SHOWN).join(', ')}${
          names.length > DISEASES_SHOWN ? ` and ${String(names.length - DISEASES_SHOWN)} more` : ''
        }`;
  const others =
    report.orthologs.length > 1
      ? ` Also: ${report.orthologs
          .slice(1)
          .map((o) => o.symbol)
          .join(', ')}.`
      : '';
  return `Human orthologue of ${gene.symbol}: [${best.symbol}](${allianceUrl(best.id)}) (${String(best.methods)} of ${String(best.of)} methods agree${match})${diseases}.${others}`;
}

/** Where a block of the page ends: a heading, list item or table row is one line; a paragraph runs to a blank line. */
function blockEnd(text: string, at: number): number {
  const lineStart = text.lastIndexOf('\n', at - 1) + 1;
  const lineEnd = text.indexOf('\n', at);
  const line = text.slice(lineStart, lineEnd === -1 ? text.length : lineEnd);
  if (/^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s|\|)/.test(line))
    return lineEnd === -1 ? text.length : lineEnd;
  const blank = /\n[ \t]*\n/g;
  blank.lastIndex = at;
  const m = blank.exec(text);
  return m ? m.index : text.replace(/\s+$/, '').length;
}

/**
 * The page with `line` as a paragraph after the block where `symbol` is
 * first written as a gene, or null if the gene is not in the page or the
 * line is already there.
 */
export function addAfterMention(
  text: string,
  gene: FlyGene,
  genes: ReadonlyMap<string, FlyGene>,
  line: string,
): string | null {
  if (text.includes(line)) return null;
  const mention = findGenes(text, genes).find((m) => m.gene.id === gene.id);
  if (!mention) return null;
  const end = blockEnd(text, mention.at);
  return `${text.slice(0, end)}\n\n${line}${end >= text.length ? '\n' : ''}${text.slice(end)}`;
}
