/**
 * One conversation with the assistant: the question goes to the model with
 * the tools, the tools it calls run here on the device, and the loop goes on
 * until it answers. Each answer is saved to a page in the vault, with its
 * sources as links, and its cost is added to the month's total.
 */
import type {
  BetaContentBlock,
  BetaContentBlockParam,
  BetaMessage,
  BetaMessageParam,
  BetaTool,
  BetaToolResultBlockParam,
  MessageCreateParamsStreaming,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type {
  AssistantAttachment,
  AssistantRequest,
  AssistantRun,
  AssistantSuggestion,
  ModuleContext,
} from '@core/api';
import { attachmentBlocks } from './attachments';
import { CITATION, citedIds, SourceBook, type Source } from './sources';
import {
  CONVERSATIONS_FOLDER,
  costOf,
  MODELS,
  type AiSettings,
  type SettingsStore,
} from './settings';
import { buildChangeTools, CHANGE_TOOLS } from './changes';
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
export const MAX_STEPS = 20;

export const SYSTEM = `You are Morgan, the assistant inside BenchWork, a research notebook. You answer questions from the person's own vault: their notes, lab records, protocols, meeting notes and literature notes.

How to work:
- Use the tools to find and read what you need before answering. When a search finds little, try other words: the search matches words, not meaning. Read the most relevant results rather than relying on snippets alone.
- Every statement drawn from the vault must cite its source label in square brackets straight after it, such as [S2] or [S1, S4]. Only cite labels the tools gave you, and only for what that source says.
- If the vault does not hold the answer, say so plainly. You may add general scientific knowledge where it helps, but say clearly that it is not from their notes.
- Never invent results, dates, genotypes, stock numbers, quantities or references.
- Change files only when the person asks you to do something, such as "add this to my notes", "tick off the PCR task" or "make a page for the meeting". Never change anything to answer a question. Read a page before you edit it, and change only what was asked.
- After changing something, say briefly what you changed. The person sees each change with Undo.
- If you have no tools to change files, say what you suggest and the person will decide.

Pages are Markdown: tasks are lines such as "- [ ] Order fly food 📅 2026-12-02", ticked as "- [x]".

Style: UK English. Plain, short paragraphs, and simple lists starting with "- " where they help. No headings, no tables, no em dashes. Keep answers as short as the question allows.`;

/** The tool an action's structured answer comes back through. */
export const ANSWER_TOOL = 'give_answer';

/** What an action adds to a question. */
export interface AskExtras {
  /** Shown as the question's heading, such as "Make a lab note". */
  label?: string;
  /** Shown instead of a long question. */
  brief?: string;
  /** How to go about it: sent after the question, never shown. */
  guidance?: string;
  attach?: readonly AssistantAttachment[];
  answer?: AssistantRequest['answer'];
}

export interface Turn {
  question: string;
  /** The action that asked, if one did. */
  label: string | null;
  /** A short line shown instead of a long question from an action. */
  brief: string | null;
  /** Titles of the pictures and PDFs sent with the question. */
  attached: string[];
  /** The answer went to the module that asked, to show as a suggestion. */
  handed: boolean;
  /** What the module that asked would add, for the person to accept here. */
  suggestion: AssistantSuggestion | null;
  /** The answer so far; the final answer once `done`. */
  answer: string;
  /** What the tools are doing, newest last, while the answer is worked out. */
  steps: string[];
  /** What Morgan changed, in order, each with whether it can still be undone. */
  changes: ChangeShown[];
  error: string | null;
  done: boolean;
}

export interface ChangeShown {
  id: string;
  summary: string;
  /** The page or record to open, if there is one. */
  path: string | null;
  undo: 'ready' | 'done' | 'none';
  /** Why an undo did not work, if it did not. */
  problem: string | null;
}

export interface ConversationState {
  turns: Turn[];
  busy: boolean;
  /** The page the conversation is saved in, once it has one. */
  page: string | null;
  /** An action's question waiting for the person to change and send it. */
  draft: (AskExtras & { question: string }) | null;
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
  private state: ConversationState = { turns: [], busy: false, page: null, draft: null };
  private readonly listeners = new Set<() => void>();
  private history: BetaMessageParam[] = [];
  private book = new SourceBook();
  private abort: AbortController | null = null;
  private readonly undos = new Map<string, () => Promise<void>>();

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

  /**
   * Undoes one of Morgan's changes. Undoing in reverse order works best, as
   * a page may have been edited and then moved.
   */
  async undo(id: string): Promise<void> {
    const undo = this.undos.get(id);
    if (!undo) return;
    let problem: string | null = null;
    try {
      await undo();
      this.undos.delete(id);
    } catch (err) {
      problem = err instanceof Error ? err.message : String(err);
    }
    this.set({
      turns: this.state.turns.map((turn) => ({
        ...turn,
        changes: turn.changes.map((c) =>
          c.id === id ? { ...c, undo: problem === null ? 'done' : 'ready', problem } : c,
        ),
      })),
    });
  }

  /** Starts afresh. The previous conversation stays saved in its page. */
  reset(): void {
    this.undos.clear();
    this.abort?.abort();
    this.history = [];
    this.book = new SourceBook();
    this.set({ turns: [], busy: false, page: null, draft: null });
  }

  stop(): void {
    this.abort?.abort();
  }

  /**
   * An action's question: a fresh conversation, asked straight away, or
   * waiting in the box when the person wants to change it first.
   */
  start(request: AssistantRun): void {
    if (this.state.busy) {
      throw new Error('Morgan is still answering. Wait or stop it, then try again.');
    }
    if (this.state.turns.length > 0 || this.state.draft !== null) this.reset();
    if (this.settings.current) this.book.rememberScope(this.settings.current);
    const extras: AskExtras = {
      label: request.label,
      ...(request.brief !== undefined ? { brief: request.brief } : {}),
      ...(request.guidance !== undefined ? { guidance: request.guidance } : {}),
      ...(request.attach ? { attach: request.attach } : {}),
      ...(request.answer ? { answer: request.answer } : {}),
    };
    if (request.edit) {
      this.set({ draft: { ...extras, question: request.question } });
      return;
    }
    void this.ask(request.question, null, extras);
  }

  /** Puts away an action's waiting question. */
  dropDraft(): void {
    this.set({ draft: null });
  }

  /**
   * Asks a question. `page` is the page open beside the panel, mentioned to
   * the model so a question about "this page" can be answered.
   */
  async ask(question: string, page: string | null, extras: AskExtras = {}): Promise<void> {
    const asked = question.trim();
    if (asked === '' || this.state.busy) return;
    this.set({
      busy: true,
      draft: null,
      turns: [
        ...this.state.turns,
        {
          question: asked,
          label: extras.label ?? null,
          // A question the person changed first is shown as they wrote it.
          brief:
            extras.brief !== undefined &&
            (this.state.draft === null || asked === this.state.draft.question.trim())
              ? extras.brief
              : null,
          attached: (extras.attach ?? []).map((a) => a.title),
          handed: false,
          suggestion: null,
          answer: '',
          steps: [],
          changes: [],
          error: null,
          done: false,
        },
      ],
    });
    const before = this.history.slice();
    const abort = new AbortController();
    this.abort = abort;
    try {
      const settings = await this.settings.load();
      const key = await this.settings.key();
      if (key === null) {
        throw new Error('Add your Anthropic API key in Settings, under Modules, Morgan.');
      }
      const opening = [`Today is ${today(this.now())}.`];
      if (page !== null && readable(page, settings)) {
        this.book.mention(page);
        opening.push(`The page open beside this conversation is "${page}".`);
      }
      const { blocks, lines } = await attachmentBlocks(
        this.ctx,
        extras.attach ?? [],
        settings,
        this.book,
      );
      if (lines.length > 0) opening.push(`\n\nSent with this question:\n${lines.join('\n')}`);
      if (extras.answer) {
        opening.push(
          `\n\nWhen you have ${extras.answer.describe}, give it by calling the ${ANSWER_TOOL} tool once. Do not also write it out as text: a short note on anything the person should check is enough.`,
        );
      }
      const guidance = extras.guidance !== undefined ? `\n\n${extras.guidance}` : '';
      this.pushUser([
        ...blocks,
        { type: 'text', text: `${opening.join(' ')}\n\n${asked}${guidance}` },
      ]);
      const { text, handed, suggestion } = await this.run(
        settings,
        this.send(key),
        abort.signal,
        extras.answer,
      );
      this.updateTurn({ answer: text, handed, suggestion, done: true });
      await this.save(settings);
    } catch (err) {
      // Leave the history as it was before this question, so the next one
      // starts from a conversation the API will accept.
      this.history = before;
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

  /** Adds to the person's side of the history, joining a turn that ended with tool results. */
  private pushUser(content: BetaContentBlockParam[]): void {
    const last = this.history.at(-1);
    if (last?.role === 'user' && Array.isArray(last.content)) {
      this.history[this.history.length - 1] = { ...last, content: [...last.content, ...content] };
      return;
    }
    this.history.push({ role: 'user', content });
  }

  private async run(
    settings: AiSettings,
    send: Send,
    signal: AbortSignal,
    wanted?: AssistantRequest['answer'],
  ): Promise<{ text: string; handed: boolean; suggestion: AssistantSuggestion | null }> {
    const tools = buildTools(this.ctx, settings, this.book);
    // Actions end in a suggestion; a question can change things when allowed.
    if (settings.makeChanges && !wanted) {
      const record = (summary: string, path: string | null, undo: (() => Promise<void>) | null) => {
        const id = crypto.randomUUID();
        if (undo) this.undos.set(id, undo);
        const shown: ChangeShown = {
          id,
          summary,
          path,
          undo: undo ? 'ready' : 'none',
          problem: null,
        };
        this.updateTurn({ changes: [...(this.state.turns.at(-1)?.changes ?? []), shown] });
      };
      for (const [name, tool] of buildChangeTools(this.ctx, settings, record))
        tools.set(name, tool);
    }
    const definitions: BetaTool[] = [...tools.values()].map((t) => t.definition);
    if (wanted) {
      definitions.push({
        name: ANSWER_TOOL,
        description: `Gives ${wanted.describe} to BenchWork, which shows it to the person as a suggestion they accept or not. Call it once, when the answer is complete.`,
        input_schema: wanted.schema as BetaTool['input_schema'],
        strict: true,
      });
    }
    let reminded = false;
    for (let step = 0; step < MAX_STEPS; step += 1) {
      const current = await this.settings.forRequest(this.now());
      if (this.book.touchesPrivateFolder(current)) {
        throw new Error('Folder privacy has changed. Start a new conversation to continue.');
      }
      signal.throwIfAborted();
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
      if (message.stop_reason === 'max_tokens') {
        if (wanted) throw new Error('The answer was too long and was cut short.');
        return {
          text: `${textOf(message.content)}\n\n(The answer was cut short.)`,
          handed: false,
          suggestion: null,
        };
      }
      if (message.stop_reason !== 'tool_use') {
        if (!wanted) return { text: textOf(message.content), handed: false, suggestion: null };
        // An action needs its answer through the tool: ask once more.
        if (reminded) throw new Error('Morgan did not give an answer in the form needed.');
        reminded = true;
        this.pushUser([
          { type: 'text', text: `Please give the answer by calling the ${ANSWER_TOOL} tool.` },
        ]);
        continue;
      }

      const calls = message.content.flatMap((b) => (b.type === 'tool_use' ? [b] : []));
      const note = textOf(message.content);
      this.updateTurn({ answer: '' });
      const given: { input?: unknown; done: boolean } = { done: false };
      const answer = async (call: (typeof calls)[number]): Promise<BetaToolResultBlockParam> => {
        const tool = tools.get(call.name);
        const input =
          call.input !== null && typeof call.input === 'object'
            ? (call.input as Record<string, unknown>)
            : {};
        if (wanted && call.name === ANSWER_TOOL) {
          given.input = call.input;
          given.done = true;
          return { type: 'tool_result', tool_use_id: call.id, content: 'Shown to the person.' };
        }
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
          this.book.rememberScope(settings);
          const why = err instanceof Error ? err.message : String(err);
          return {
            type: 'tool_result',
            tool_use_id: call.id,
            content: `The tool failed: ${why}`,
            is_error: true,
          };
        }
      };
      // Reading runs side by side; changes go one at a time, in order.
      const results: BetaToolResultBlockParam[] = [];
      if (calls.some((call) => CHANGE_TOOLS.has(call.name))) {
        for (const call of calls) {
          signal.throwIfAborted();
          results.push(await answer(call));
        }
      } else {
        results.push(...(await Promise.all(calls.map(answer))));
      }
      if (signal.aborted) throw new Error('Stopped.');
      this.history.push({ role: 'user', content: results });
      if (given.done && wanted) {
        const suggestion = (await wanted.use(given.input)) ?? null;
        return { text: note, handed: true, suggestion };
      }
    }
    throw new Error('Morgan took too many steps without answering. Try a narrower question.');
  }

  /** Append only the new turn, leaving earlier answers and the person's edits in place. */
  private async save(settings: AiSettings): Promise<void> {
    const turn = this.state.turns.at(-1);
    if (!turn) return;
    const blocks = ['', `## ${turn.label ?? 'Question'}`, '', turn.brief ?? turn.question];
    if (turn.attached.length > 0) blocks.push('', `Sent with it: ${turn.attached.join(', ')}.`);
    blocks.push('', '## Answer', '');
    const answer = turn.suggestion
      ? `${turn.answer}\n\n${turn.suggestion.preview}`.trim()
      : turn.handed
        ? `${turn.answer}\n\n(The answer was shown as a suggestion where it was asked for.)`.trim()
        : turn.answer;
    blocks.push(await this.linked(answer));
    if (turn.changes.length > 0) {
      blocks.push('', 'Changes:', '');
      for (const c of turn.changes) blocks.push(`- ${c.summary}`);
    }
    const cited = citedIds(turn.answer)
      .map((id) => this.book.get(id))
      .filter((s): s is Source => s !== undefined);
    if (cited.length > 0) {
      blocks.push('', 'Sources:', '');
      for (const source of cited)
        blocks.push(`- ${source.id}: ${await this.link(source, source.title)}`);
    }
    const section = `${blocks.join('\n')}\n`;
    if (this.state.page !== null) {
      await this.ctx.app.appendToPage(this.state.page, section);
      return;
    }
    const title = titleFrom(turn.label ?? turn.question);
    const day = today(this.now());
    await this.ctx.vault.ensureDir(CONVERSATIONS_FOLDER);
    const name = await this.ctx.vault.freeName(CONVERSATIONS_FOLDER, `${day} ${title}`, '.md');
    const page = `${CONVERSATIONS_FOLDER}/${name}`;
    const header = [
      '---',
      'tags: [morgan]',
      '---',
      '',
      `# ${title}`,
      '',
      `A conversation with Morgan (${MODELS[settings.model].label.split(':')[0] ?? settings.model}), ${day}.`,
    ].join('\n');
    await this.ctx.vault.createNew(page, `${header}\n${section}`);
    this.set({ page });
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
