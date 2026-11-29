/**
 * Pictures and PDFs sent with a question, such as handwriting to read or a
 * paper to summarise. Each becomes a labelled source, so the answer can cite
 * and link back to the file it came from. Nothing in a private folder is sent.
 */
import type { BetaContentBlockParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { AssistantAttachment, ModuleContext } from '@core/api';
import type { AiSettings } from './settings';
import type { SourceBook } from './sources';
import { readable } from './tools';

/** The largest PDF the API takes in one request is 32 MB; leave room for the rest. */
export const PDF_LIMIT = 30 * 1024 * 1024;
/** The most of a page sent with a question, in characters. */
export const PAGE_LIMIT = 40_000;
const FRONTMATTER = /^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;

/** A picture larger than this is too big to send; the API's own limit is 5 MB. */
export const IMAGE_LIMIT = 5 * 1024 * 1024;

/** Base64 for bytes, in chunks so large files do not overflow the call stack. */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function fileName(path: string): string {
  return path.split('/').pop() ?? path;
}

/**
 * The content blocks for `attachments`, and a line naming each one with its
 * source label for the question's text.
 */
export async function attachmentBlocks(
  ctx: ModuleContext,
  attachments: readonly AssistantAttachment[],
  settings: AiSettings,
  book: SourceBook,
  /** The most of each page sent, in characters. */
  pageLimit: number = PAGE_LIMIT,
): Promise<{ blocks: BetaContentBlockParam[]; lines: string[] }> {
  const blocks: BetaContentBlockParam[] = [];
  const lines: string[] = [];
  for (const item of attachments) {
    if (!readable(item.path, settings)) {
      throw new Error(
        `${fileName(item.path)} is in a private or hidden folder, so Morgan cannot read it.`,
      );
    }
    const source = book.add({ path: item.path, title: item.title });
    if (item.kind === 'image') {
      // Base64 is four characters for every three bytes.
      if ((item.data.length * 3) / 4 > IMAGE_LIMIT) {
        throw new Error(`${item.title} is too large a picture to send.`);
      }
      blocks.push({
        type: 'image',
        source: { type: 'base64', media_type: item.mediaType, data: item.data },
      });
      lines.push(`[${source.id}] ${item.title} (picture, from ${item.path})`);
    } else if (item.kind === 'page') {
      const whole = (await ctx.vault.readText(item.path)).replace(FRONTMATTER, '');
      const text =
        whole.length > pageLimit ? `${whole.slice(0, pageLimit)}\n\n(The page goes on.)` : whole;
      blocks.push({
        type: 'document',
        source: { type: 'text', media_type: 'text/plain', data: text === '' ? '(empty)' : text },
        title: item.title,
      });
      lines.push(`[${source.id}] ${item.title} (page, ${item.path})`);
    } else {
      const bytes = await ctx.vault.readBytes(item.path);
      if (bytes.length > PDF_LIMIT) {
        throw new Error(`${fileName(item.path)} is over 30 MB, too large to send.`);
      }
      blocks.push({
        type: 'document',
        source: { type: 'base64', media_type: 'application/pdf', data: toBase64(bytes) },
        title: item.title,
      });
      lines.push(`[${source.id}] ${item.title} (PDF, ${item.path})`);
    }
  }
  return { blocks, lines };
}
