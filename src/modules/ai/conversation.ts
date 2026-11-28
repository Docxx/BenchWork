/**
 * One conversation with the assistant: the question goes to the model with
 * the tools, the tools it calls run here on the device, and the loop goes on
 * until it answers. Each answer is saved to a page in the vault, with its
 * sources as links, and its cost is added to the month's total.
 */
import type {
  BetaContentBlock,
  BetaMessage,
  BetaMessageParam,
  BetaToolResultBlockParam,
  MessageCreateParamsStreaming,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { ModuleContext } from '@core/api';
import { CITATION, citedIds, SourceBook, type Source } from './sources';
import {
  CONVERSATIONS_FOLDER,
  costOf,
  MODELS,
  type AiSettings,
  type SettingsStore,
} from './settings';
import { buildTools, readable } from './tools';

/** The request the loop sends, without the parts the sender adds itself. */
export type Request = Omit<MessageCreateParamsStreaming, 'stream'>;

/** Sends a request, calling `onText` as the answer streams in. */
export type Send = (
  request: Request,
  onText: (delta: string) => void,
  signal: AbortSignal,
) => Promise<BetaMessage>;

/** Most model calls for one question, so a confused loop cannot run up a bill. */
export const MAX_STEPS = 12;

export const SYSTEM = `You are the assistant inside BenchWork, a research notebook. You answer questions from the person's own vault: their notes, lab records, protocols, meeting notes and literature notes.

How to work:
- Use the tools to find and read what you need before answering. When a search finds little, try other words: the search matches words, not meaning. Read the most relevant results rather than relying on snippets alone.
- Every statement drawn from the vault must cite its source label in square brackets straight after it, such as [S2] or [S1, S4]. Only cite labels the tools gave you, and only for what that source says.
- If the vault does not hold the answer, say so plainly. You may add general scientific knowledge where it helps, but say clearly that it is not from their notes.
- Never invent results, dates, genotypes, stock numbers, quantities or references.
- You cannot change files. When something should change, say what you suggest and the person will decide.

Style: UK English. Plain, short paragraphs, and simple lists starting with "- " where they help. No headings, no tables, no em dashes. Keep answers as short as the question allows.`;

export interface Turn {
  question: string;
  /** The answer so far; the final answer once `done`. */
  answer: string;
  /** What the tools are doing, newest last, while the answer is worked out. */
  steps: string[];
  error: string | null;
  done: boolean;
}

export interface ConversationState {
  turns: Turn[];
  busy: boolean;
  /** The page the conversation is saved in, once it has one. */
  page: string | null;
}

function textOf(content: readonly BetaContentBlock[]): string {
  return content
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('')
    .trim();
}

function today(now: Date): string {
  return now.toLocaleDateString('en-CA');
}

/** A safe, short file name from a question. */
export function titleFrom(question: string): string {
  const plain = question
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= 60) return plain || 'Conversation';
  const cut = plain.slice(0, 60);
  const space = cut.lastIndexOf(' ');
  return (space > 30 ? cut.slice(0, space) : cut).trim();
}

export class Conversation {
  private state: ConversationState = { turns: [], busy: false, page: null };
  private readonly listeners = new Set<() => void>();
  private history: BetaMessageParam[] = [];
  private book = new SourceBook();
  private abort: AbortController | null = null;

  constructor(
    private readonly ctx: ModuleContext,
    private readonly settings: SettingsStore,
    private readonly send: (key: string) => Send,
    private readonly now: () => Date = () => new Date(),
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  snapshot = (): ConversationState => this.state;

  sources(): SourceBook {
    return this.book;
  }

  private set(next: Partial<ConversationState>): void {
    this.state = { ...this.state, ...next };
    for (const listener of this.listeners) listener();
  }

  private updateTurn(change: Partial<Turn>): void {
    const turns = [...this.state.turns];
    const last = turns.at(-1);
    if (!last) return;
    turns[turns.length - 1] = { ...last, ...change };
    this.set({ turns });
  }

  /** Starts afresh. The previous conversation stays saved in its page. */
  reset(): void {
    this.abort?.abort();
    this.history = [];
    this.book = new SourceBook();
    this.set({ turns: [], busy: false, page: null });
  }

  stop(): void {
    this.abort?.abort();
  }

  /**
   * Asks a question. `page` is the page open beside the panel, mentioned to
   * the model so a question about "this page" can be answered.
   */
  async ask(question: string, page: string | null): Promise<void> {
    const asked = question.trim();
    if (asked === '' || this.state.busy) return;
    this.set({
      busy: true,
      turns: [
        ...this.state.turns,
        { question: asked, answer: '', steps: [], error: null, done: false },
      ],
    });
    const before = this.history.length;
    const abort = new AbortController();
    this.abort = abort;
    try {
      const settings = await this.settings.load();
      const key = await this.settings.key();
      if (key === null) {
        throw new Error('Add your Anthropic API key in Settings, under Modules, Assistant.');
      }
      const spent = await this.settings.spent(this.now());
      if (settings.monthlyLimit > 0 && spent >= settings.monthlyLimit) {
        throw new Error(
          `This month's spend has reached $${settings.monthlyLimit.toFixed(2)}. Raise the limit in the Assistant settings to keep asking.`,
        );
      }
      const opening = [`Today is ${today(this.now())}.`];
      if (page !== null && readable(page, settings)) {
        opening.push(`The page open beside this conversation is "${page}".`);
      }
      this.history.push({ role: 'user', content: `${opening.join(' ')}\n\n${asked}` });
      const answer = await this.run(settings, this.send(key), abort.signal);
      this.updateTurn({ answer, done: true });
      await this.save(settings);
    } catch (err) {
      // Leave the history as it was before this question, so the next one
      // starts from a conversation the API will accept.
      this.history.length = before;
      const message = abort.signal.aborted
        ? 'Stopped.'
        : err instanceof Error
          ? err.message
          : String(err);
      this.updateTurn({ error: message, done: true });
    } finally {
      this.abort = null;
      this.set({ busy: false });
    }
  }

  private async run(settings: AiSettings, send: Send, signal: AbortSignal): Promise<string> {
    const tools = buildTools(this.ctx, settings, this.book);
    const definitions = [...tools.values()].map((t) => t.definition);
    for (let step = 0; step < MAX_STEPS; step += 1) {
      let streamed = '';
      const message = await send(
        {
          model: settings.model,
          max_tokens: 16_000,
          system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
          tools: definitions,
          messages: this.history,
          output_config: { effort: 'medium' },
        },
        (delta) => {
          streamed += delta;
          this.updateTurn({ answer: streamed });
        },
        signal,
      );
      await this.settings.addSpend(costOf(settings.model, message.usage), this.now());
      // The whole reply goes back unchanged, thinking included.
      this.history.push({ role: 'assistant', content: message.content });

      if (message.stop_reason === 'refusal') {
        throw new Error('The model declined to answer that question.');
      }
      if (message.stop_reason !== 'tool_use') {
        if (message.stop_reason === 'max_tokens') {
          return `${textOf(message.content)}\n\n(The answer was cut short.)`;
        }
        return textOf(message.content);
      }

      const calls = message.content.flatMap((b) => (b.type === 'tool_use' ? [b] : []));
      this.updateTurn({ answer: '' });
      const results = await Promise.all(
        calls.map(async (call): Promise<BetaToolResultBlockParam> => {
          const tool = tools.get(call.name);
          const input =
            call.input !== null && typeof call.input === 'object'
              ? (call.input as Record<string, unknown>)
              : {};
          if (!tool) {
            return {
              type: 'tool_result',
              tool_use_id: call.id,
              content: `No tool called ${call.name}.`,
              is_error: true,
            };
          }
          this.updateTurn({
            steps: [...(this.state.turns.at(-1)?.steps ?? []), tool.describe(input)],
          });
          try {
            return { type: 'tool_result', tool_use_id: call.id, content: await tool.run(input) };
          } catch (err) {
            const why = err instanceof Error ? err.message : String(err);
            return {
              type: 'tool_result',
              tool_use_id: call.id,
              content: `The tool failed: ${why}`,
              is_error: true,
            };
          }
        }),
      );
      if (signal.aborted) throw new Error('Stopped.');
      this.history.push({ role: 'user', content: results });
    }
    throw new Error(
      'The assistant took too many steps without answering. Try a narrower question.',
    );
  }

  /** Writes the conversation to its page, giving it one on the first answer. */
  private async save(settings: AiSettings): Promise<void> {
    const turns = this.state.turns.filter((t) => t.done && t.error === null);
    const first = turns[0];
    if (!first) return;
    let page = this.state.page;
    if (page === null) {
      await this.ctx.vault.ensureDir(CONVERSATIONS_FOLDER);
      // freeName gives the file name only, not its folder.
      const name = await this.ctx.vault.freeName(
        CONVERSATIONS_FOLDER,
        `${today(this.now())} ${titleFrom(first.question)}`,
        '.md',
      );
      page = `${CONVERSATIONS_FOLDER}/${name}`;
      this.set({ page });
    }
    const blocks: string[] = [
      '---',
      'tags: [assistant]',
      '---',
      '',
      `# ${titleFrom(first.question)}`,
      '',
      `A conversation with the assistant (${MODELS[settings.model].label.split(':')[0] ?? settings.model}), ${today(this.now())}.`,
    ];
    for (const turn of turns) {
      blocks.push('', '## Question', '', turn.question, '', '## Answer', '');
      blocks.push(await this.linked(turn.answer));
      const cited = citedIds(turn.answer)
        .map((id) => this.book.get(id))
        .filter((s): s is Source => s !== undefined);
      if (cited.length > 0) {
        blocks.push('', 'Sources:', '');
        for (const source of cited)
          blocks.push(`- ${source.id}: ${await this.link(source, source.title)}`);
      }
    }
    await this.ctx.vault.writeText(page, `${blocks.join('\n')}\n`);
  }

  /** A wiki link to a source, shown as `label`. */
  private async link(source: Source, label: string): Promise<string> {
    const target = await this.ctx.app.linkTarget(source.path);
    return `[[${target}|${label.replace(/[[\]|]/g, ' ')}]]`;
  }

  /** The answer with each `[S3]` turned into a link to that source. */
  private async linked(answer: string): Promise<string> {
    const links = new Map<string, string>();
    for (const id of citedIds(answer)) {
      const source = this.book.get(id);
      if (source) links.set(id, await this.link(source, id));
    }
    return answer.replace(CITATION, (_all, ids: string) =>
      ids
        .split(',')
        .map((id) => id.trim())
        .map((id) => links.get(id) ?? `[${id}]`)
        .join(' '),
    );
  }
}
