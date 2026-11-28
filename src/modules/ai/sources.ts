/**
 * The files an answer drew on. Each one the tools hand the model gets a short
 * label, S1, S2 and so on, and the model cites those labels; the panel turns
 * them back into links.
 */
import type { AssistantSource } from '@core/api';

export interface Source extends AssistantSource {
  id: string;
}

export class SourceBook {
  private readonly list: Source[] = [];

  /** The label for `source`, reusing one given before for the same file and page. */
  add(source: AssistantSource): Source {
    const found = this.list.find(
      (s) => s.path === source.path && s.page === source.page && s.heading === source.heading,
    );
    if (found) return found;
    const entry: Source = { ...source, id: `S${String(this.list.length + 1)}` };
    this.list.push(entry);
    return entry;
  }

  get(id: string): Source | undefined {
    return this.list.find((s) => s.id === id);
  }

  all(): readonly Source[] {
    return this.list;
  }
}

/** A piece of an answer: plain text, or a citation of one source. */
export type AnswerPart = { text: string } | { source: Source } | { missing: string };

export const CITATION = /\[(S\d{1,4}(?:\s*,\s*S\d{1,4})*)\]/g;

/** Splits an answer at its `[S3]` or `[S1, S4]` citations. */
export function splitCitations(text: string, book: SourceBook): AnswerPart[] {
  const parts: AnswerPart[] = [];
  let last = 0;
  for (const match of text.matchAll(CITATION)) {
    const at = match.index;
    if (at > last) parts.push({ text: text.slice(last, at) });
    for (const id of (match[1] ?? '').split(',').map((s) => s.trim())) {
      const source = book.get(id);
      parts.push(source ? { source } : { missing: id });
    }
    last = at + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

/** The ids an answer actually cites, in order, each once. */
export function citedIds(text: string): string[] {
  const ids: string[] = [];
  for (const match of text.matchAll(CITATION)) {
    for (const id of (match[1] ?? '').split(',').map((s) => s.trim())) {
      if (!ids.includes(id)) ids.push(id);
    }
  }
  return ids;
}
