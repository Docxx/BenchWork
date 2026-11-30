/**
 * Viva practice: Morgan as an examiner, asking one question at a time from
 * the person's own chapters and notes, pushing on weak answers, and at the
 * end writing a feedback page. The chapters are sent once and cached, so
 * each later turn costs little. Every examiner turn comes through a tool,
 * and the person's answer goes back as that tool's result, so the questions
 * and answers on the feedback page are exactly as they were.
 */
import type {
  BetaContentBlockParam,
  BetaMessage,
  BetaMessageParam,
  BetaTool,
  BetaToolUseBlock,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { ModuleContext } from '@core/api';
import { attachmentBlocks } from './attachments';
import type { Send } from './conversation';
import { CONVERSATIONS_FOLDER, costOf, type AiSettings, type SettingsStore } from './settings';
import { SourceBook } from './sources';

export type Manner = 'supportive' | 'typical' | 'tough';
export const MANNERS: readonly { manner: Manner; label: string; how: string }[] = [
  {
    manner: 'supportive',
    label: 'Supportive',
    how: 'Warm and encouraging, as an examiner who wants the candidate to show their best. Still ask real questions, and still follow up on weak answers, but gently.',
  },
  {
    manner: 'typical',
    label: 'Typical',
    how: 'Courteous and fair, probing where an answer is thin, as most examiners are.',
  },
  {
    manner: 'tough',
    label: 'Tough',
    how: 'Rigorous and sceptical, as a demanding external examiner: challenge assumptions, ask for evidence, and press on anything vague or overstated. Never rude.',
  },
];
export const LENGTHS = [5, 10, 15] as const;

/** The most of each chapter sent, in characters, and of all of them together. */
export const CHAPTER_LIMIT = 200_000;
export const TOTAL_LIMIT = 500_000;
/** Follow-ups on one main question before moving on. */
export const MAX_FOLLOW_UPS = 2;

export interface VivaSetup {
  /** Chapters and other sources: pages and PDFs in the vault. */
  sources: { path: string; title: string }[];
  manner: Manner;
  /** Main questions, not counting follow-ups. */
  questions: number;
}

export interface VivaTurn {
  /** What the examiner said: any reaction to the last answer, then the question. */
  said: string;
  kind: 'main' | 'follow-up';
  /** The part of the thesis it comes from, as the examiner named it. */
  from: string;
  /** The person's answer, once given. */
  answer: string | null;
}

export interface VivaFeedback {
  overall: string;
  items: { question: number; strong: string; weak: string; reread: string }[];
  weakPoints: string[];
}

export interface VivaState {
  phase: 'setup' | 'running' | 'feedback' | 'done';
  setup: VivaSetup | null;
  turns: VivaTurn[];
  busy: boolean;
  error: string | null;
  /** The feedback page, once written. */
  page: string | null;
}

const EXAMINER_TOOL = 'ask_question';
const FEEDBACK_TOOL = 'give_feedback';

const TOOLS: BetaTool[] = [
  {
    name: EXAMINER_TOOL,
    description:
      "Says your next words to the candidate: a brief reaction to their last answer if there was one, then one question. The candidate's answer comes back as this tool's result.",
    input_schema: {
      type: 'object',
      properties: {
        say: {
          type: 'string',
          description: 'What you say: at most one short sentence of reaction, then one question.',
        },
        kind: {
          type: 'string',
          enum: ['main', 'follow-up'],
          description: 'A new main question, or a follow-up pushing on the last answer.',
        },
        from: {
          type: 'string',
          description:
            'The part of the thesis the question comes from, such as "Chapter 3, Figure 3.2", with its source label such as [S1].',
        },
      },
      required: ['say', 'kind', 'from'],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: FEEDBACK_TOOL,
    description: 'Gives your feedback on the whole viva, once it is over.',
    input_schema: {
      type: 'object',
      properties: {
        overall: {
          type: 'string',
          description: 'Two to four sentences on how the viva went overall.',
        },
        items: {
          type: 'array',
          description: 'Feedback on each question asked, by its number.',
          items: {
            type: 'object',
            properties: {
              question: { type: 'integer', description: 'The question number given.' },
              strong: { type: 'string', description: 'What was strong in the answer, or "".' },
              weak: { type: 'string', description: 'What was weak or missing, and why, or "".' },
              reread: {
                type: 'string',
                description: 'What to reread in the thesis or notes, with source labels, or "".',
              },
            },
            required: ['question', 'strong', 'weak', 'reread'],
            additionalProperties: false,
          },
        },
        weak_points: {
          type: 'array',
          items: { type: 'string' },
          description: 'The main weak points to work on, each one short line, at most eight.',
        },
      },
      required: ['overall', 'items', 'weak_points'],
      additionalProperties: false,
    },
    strict: true,
  },
];

export function examinerSystem(setup: VivaSetup): string {
  const manner = MANNERS.find((m) => m.manner === setup.manner) ?? MANNERS[1];
  return [
    "You are an examiner in a PhD viva, run inside BenchWork for the candidate's practice. The candidate's thesis chapters and notes are sent at the start, each with a source label such as [S1].",
    `Manner: ${manner?.how ?? ''}`,
    `Length: ${String(setup.questions)} main questions. Follow-ups do not count towards that.`,
    '',
    'How to examine:',
    `- Ask one question at a time, always through the ${EXAMINER_TOOL} tool, and wait for the answer. Never write questions as plain text.`,
    '- Ask what examiners ask: why this approach, what a result means, what else could explain it, what the limits are, how it fits the field, what the candidate would do next. Spread the main questions across the chapters, from broad to specific.',
    '- Base questions on what the chapters and notes actually say, and name where each comes from.',
    `- Weigh each answer against the chapters and data. If it is vague, weak, wrong or misses something important, ask a follow-up that pushes on that point (at most ${String(MAX_FOLLOW_UPS)} on one main question). If it is strong, acknowledge it briefly and move on.`,
    '- Do not teach or give the answer during the viva; keep any reaction to one short sentence. Your feedback comes at the end.',
    `- When told the viva is over, give your feedback through the ${FEEDBACK_TOOL} tool: honest and specific, naming what to reread with source labels.`,
    '',
    'UK English, no em dashes. Speak as an examiner would, plainly.',
  ].join('\n');
}

/** How many main questions have been asked so far. */
export const mainAsked = (turns: readonly VivaTurn[]) =>
  turns.filter((t) => t.kind === 'main').length;

/** Follow-ups since the last main question. */
const followUps = (turns: readonly VivaTurn[]) => {
  let n = 0;
  for (let i = turns.length - 1; i >= 0 && turns[i]?.kind === 'follow-up'; i -= 1) n += 1;
  return n;
};

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export function parseFeedback(value: unknown): VivaFeedback {
  const raw = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const items = Array.isArray(raw['items']) ? raw['items'] : [];
  return {
    overall: str(raw['overall']),
    items: items.flatMap((i: unknown) => {
      if (typeof i !== 'object' || i === null) return [];
      const r = i as Record<string, unknown>;
      const question = typeof r['question'] === 'number' ? Math.floor(r['question']) : NaN;
      if (!Number.isFinite(question)) return [];
      return [
        { question, strong: str(r['strong']), weak: str(r['weak']), reread: str(r['reread']) },
      ];
    }),
    weakPoints: (Array.isArray(raw['weak_points']) ? raw['weak_points'] : [])
      .map(str)
      .filter((w) => w !== '')
      .slice(0, 8),
  };
}

const dayOf = (d: Date) => d.toLocaleDateString('en-CA');

/** A quote block for something said, kept as it was said. */
const quoted = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => `> ${l}`)
    .join('\n');

/**
 * The feedback page: each question and answer exactly as they were, with
 * the examiner's feedback on it, the weak points, and the sources as links.
 */
export function feedbackPage(
  setup: VivaSetup,
  turns: readonly VivaTurn[],
  feedback: VivaFeedback,
  day: string,
  links: ReadonlyMap<string, string>,
): string {
  const linked = (text: string) =>
    text.replace(/\[(S\d+(?:\s*,\s*S\d+)*)\]/g, (_all, ids: string) =>
      ids
        .split(',')
        .map((id) => links.get(id.trim()) ?? `[${id.trim()}]`)
        .join(' '),
    );
  const manner = MANNERS.find((m) => m.manner === setup.manner)?.label ?? setup.manner;
  const lines = [
    '---',
    'tags: [morgan, viva]',
    '---',
    '',
    `# Viva practice, ${day}`,
    '',
    `${manner} examiner, ${String(setup.questions)} main questions, from ${setup.sources.map((s) => links.get(s.title) ?? s.title).join(', ')}.`,
    '',
    '## Overall',
    '',
    linked(feedback.overall || 'No overall feedback was given.'),
  ];
  if (feedback.weakPoints.length > 0) {
    lines.push(
      '',
      '## Weak points to work on',
      '',
      ...feedback.weakPoints.map((w) => `- ${linked(w)}`),
    );
  }
  lines.push('', '## Questions and answers');
  turns.forEach((turn, i) => {
    const n = i + 1;
    const item = feedback.items.find((f) => f.question === n);
    lines.push(
      '',
      `### ${String(n)}. ${turn.kind === 'main' ? 'Question' : 'Follow-up'}${turn.from ? `: ${linked(turn.from)}` : ''}`,
      '',
      quoted(turn.said),
      '',
      'Your answer:',
      '',
      turn.answer === null || turn.answer.trim() === '' ? '(No answer.)' : quoted(turn.answer),
    );
    if (item) {
      if (item.strong) lines.push('', `Strong: ${linked(item.strong)}`);
      if (item.weak) lines.push('', `Weak: ${linked(item.weak)}`);
      if (item.reread) lines.push('', `Reread: ${linked(item.reread)}`);
    }
  });
  return `${lines.join('\n')}\n`;
}

/** One viva at a time, kept while the view is moved or hidden. */
export class Viva {
  private state: VivaState = {
    phase: 'setup',
    setup: null,
    turns: [],
    busy: false,
    error: null,
    page: null,
  };
  private listeners = new Set<() => void>();
  private history: BetaMessageParam[] = [];
  private book = new SourceBook();
  private abort: AbortController | null = null;
  /** The examiner's last tool call, answered by the person's next answer. */
  private pending: BetaToolUseBlock | null = null;

  constructor(
    private readonly ctx: ModuleContext,
    private readonly settings: SettingsStore,
    private readonly send: (key: string) => Send,
    private readonly now: () => Date = () => new Date(),
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  snapshot = (): VivaState => this.state;

  private set(patch: Partial<VivaState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  /** Back to choosing chapters. The last feedback page stays in the vault. */
  reset(): void {
    this.abort?.abort();
    this.history = [];
    this.book = new SourceBook();
    this.pending = null;
    this.set({ phase: 'setup', setup: null, turns: [], busy: false, error: null, page: null });
  }

  stop(): void {
    this.abort?.abort();
  }

  /** Starts a viva: the chapters go once, cached, and the examiner asks the first question. */
  async start(setup: VivaSetup): Promise<void> {
    if (this.state.busy) return;
    if (setup.sources.length === 0) {
      this.set({ error: 'Choose at least one chapter.' });
      return;
    }
    this.reset();
    this.set({ phase: 'running', setup });
    await this.step(async (settings) => {
      const { blocks, lines } = await attachmentBlocks(
        this.ctx,
        setup.sources.map((s) =>
          s.path.toLowerCase().endsWith('.pdf')
            ? { kind: 'pdf' as const, title: s.title, path: s.path }
            : { kind: 'page' as const, title: s.title, path: s.path },
        ),
        settings,
        this.book,
        CHAPTER_LIMIT,
      );
      const size = blocks.reduce(
        (n, b) =>
          n + (b.type === 'document' && b.source.type === 'text' ? b.source.data.length : 0),
        0,
      );
      if (size > TOTAL_LIMIT) {
        throw new Error('Those chapters are too long to send together. Choose fewer.');
      }
      // The chapters are cached from here, so later turns read them cheaply.
      const last = blocks.at(-1);
      if (last && (last.type === 'document' || last.type === 'image')) {
        last.cache_control = { type: 'ephemeral' };
      }
      this.history.push({
        role: 'user',
        content: [
          ...blocks,
          {
            type: 'text',
            text: `The thesis and notes for this viva:\n${lines.join('\n')}\n\nPlease begin the viva with your first question.`,
          },
        ],
      });
    });
  }

  /** The person's answer to the question waiting; the examiner then asks the next. */
  async answer(text: string): Promise<void> {
    const answer = text.trim();
    const pending = this.pending;
    if (answer === '' || this.state.busy || pending === null || this.state.phase !== 'running')
      return;
    const turns = this.state.turns.map((t, i) =>
      i === this.state.turns.length - 1 ? { ...t, answer } : t,
    );
    this.set({ turns });
    const setup = this.state.setup;
    const asked = mainAsked(turns);
    const done = setup !== null && asked >= setup.questions;
    // After the last main question, at most the follow-ups allowed, then feedback.
    if (done && (followUps(turns) >= MAX_FOLLOW_UPS || turns.at(-1)?.kind === 'follow-up')) {
      await this.finish();
      return;
    }
    const note =
      followUps(turns) >= MAX_FOLLOW_UPS
        ? ' (No more follow-ups on this one: move to the next main question.)'
        : done
          ? ' (That was the last main question: ask one follow-up only if the answer needs it, otherwise say so briefly and stop by asking nothing more.)'
          : ` (Main questions asked: ${String(asked)} of ${String(setup?.questions ?? 0)}.)`;
    await this.step(() => {
      this.history.push({
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: pending.id, content: `${answer}${note}` }],
      });
      this.pending = null;
      return Promise.resolve();
    });
    // Failed, so the same question still waits for an answer.
    const after = this.snapshot();
    if (after.phase === 'running' && after.error !== null && this.pending === null)
      this.pending = pending;
  }

  /** Ends the viva now, with feedback on what was asked. */
  async finish(typed = ''): Promise<void> {
    if (this.state.busy || this.state.phase !== 'running' || this.state.turns.length === 0) return;
    const pending = this.pending;
    // An answer typed but not yet sent counts as the last answer.
    const last = this.state.turns.at(-1);
    if (pending && last && last.answer === null && typed.trim() !== '') {
      this.set({
        turns: this.state.turns.map((t, i) =>
          i === this.state.turns.length - 1 ? { ...t, answer: typed.trim() } : t,
        ),
      });
    }
    this.set({ phase: 'feedback' });
    await this.step(() => {
      const over = `The viva is over. Give your feedback through the ${FEEDBACK_TOOL} tool, numbering the questions 1 to ${String(this.state.turns.length)} in the order asked, follow-ups included.`;
      if (pending) {
        const last = this.state.turns.at(-1);
        this.history.push({
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: pending.id,
              content: last?.answer ? `${last.answer}\n\n${over}` : `(No answer.)\n\n${over}`,
            },
          ],
        });
        this.pending = null;
      } else {
        this.history.push({ role: 'user', content: [{ type: 'text', text: over }] });
      }
      return Promise.resolve();
    }, true);
    // Failed, so the viva goes on from the same question.
    const after = this.snapshot();
    if (after.error !== null && after.phase === 'running' && this.pending === null)
      this.pending = pending;
  }

  /** Sends the history, after `before` adds to it, and handles the examiner's reply. */
  private async step(
    before: (settings: AiSettings) => Promise<void>,
    feedbackFirst = false,
  ): Promise<void> {
    const kept = this.history.length;
    let wantFeedback = feedbackFirst;
    const abort = new AbortController();
    this.abort = abort;
    this.set({ busy: true, error: null });
    try {
      const settings = await this.settings.load();
      const key = await this.settings.key();
      if (key === null) {
        throw new Error('Add your Anthropic API key in Settings, under Modules, Morgan.');
      }
      await before(settings);
      const setup = this.state.setup;
      if (setup === null) throw new Error('Choose the chapters first.');
      let reminded = false;
      for (;;) {
        const current = await this.settings.forRequest(this.now());
        if (this.book.touchesPrivateFolder(current)) {
          this.reset();
          this.set({ error: 'A viva source is now private. Choose sources for a new viva.' });
          return;
        }
        abort.signal.throwIfAborted();
        const message: BetaMessage = await this.send(key)(
          {
            model: settings.model,
            max_tokens: wantFeedback ? 16_000 : 8_000,
            system: [
              { type: 'text', text: examinerSystem(setup), cache_control: { type: 'ephemeral' } },
            ],
            tools: TOOLS,
            messages: this.history,
            output_config: { effort: 'medium' },
          },
          () => undefined,
          abort.signal,
        );
        await this.settings.addSpend(costOf(settings.model, message.usage), this.now());
        this.history.push({ role: 'assistant', content: message.content });
        if (message.stop_reason === 'refusal') throw new Error('The model declined to go on.');
        // Once every main question is asked, feedback may come straight away.
        const early = message.content.find(
          (b): b is BetaToolUseBlock => b.type === 'tool_use' && b.name === FEEDBACK_TOOL,
        );
        if (!wantFeedback && early && mainAsked(this.state.turns) >= setup.questions) {
          this.set({ phase: 'feedback' });
          await this.writeFeedback(setup, parseFeedback(early.input));
          return;
        }
        const wanted = wantFeedback ? FEEDBACK_TOOL : EXAMINER_TOOL;
        const call = message.content.find(
          (b): b is BetaToolUseBlock => b.type === 'tool_use' && b.name === wanted,
        );
        const others = message.content.filter(
          (b): b is BetaToolUseBlock => b.type === 'tool_use' && b.name !== wanted,
        );
        if (call) {
          if (wantFeedback) {
            await this.writeFeedback(setup, parseFeedback(call.input));
            return;
          }
          const input = (call.input ?? {}) as Record<string, unknown>;
          // Any other tool call in the same reply is answered as not wanted now.
          if (others.length > 0) {
            this.history.push({
              role: 'user',
              content: others.map((o) => ({
                type: 'tool_result' as const,
                tool_use_id: o.id,
                content: 'Not now.',
                is_error: true,
              })),
            });
          }
          this.pending = call;
          this.set({
            turns: [
              ...this.state.turns,
              {
                said: str(input['say']),
                kind: input['kind'] === 'follow-up' ? 'follow-up' : 'main',
                from: str(input['from']),
                answer: null,
              },
            ],
          });
          return;
        }
        if (
          !wantFeedback &&
          message.stop_reason !== 'tool_use' &&
          mainAsked(this.state.turns) >= setup.questions
        ) {
          // The examiner had nothing more to ask: the viva is over.
          this.set({ phase: 'feedback' });
          wantFeedback = true;
          this.pushText(
            `The viva is over. Give your feedback through the ${FEEDBACK_TOOL} tool, numbering the questions 1 to ${String(this.state.turns.length)} in the order asked, follow-ups included.`,
            others,
          );
          continue;
        }
        if (reminded) throw new Error('Morgan did not go on in the form needed. Try again.');
        reminded = true;
        this.pushText(`Please go on by calling the ${wanted} tool.`, others);
      }
    } catch (err) {
      // Leave the history as it was, so trying again starts from a sound place.
      this.history.length = kept;
      this.set({
        error: abort.signal.aborted ? 'Stopped.' : err instanceof Error ? err.message : String(err),
        phase: wantFeedback && this.state.phase === 'feedback' ? 'running' : this.state.phase,
      });
    } finally {
      this.abort = null;
      this.set({ busy: false });
    }
  }

  /** Adds a nudge, answering any tool calls that were not the one wanted. */
  private pushText(text: string, calls: readonly BetaToolUseBlock[]): void {
    const content: BetaContentBlockParam[] = [
      ...calls.map((c) => ({
        type: 'tool_result' as const,
        tool_use_id: c.id,
        content: 'Not now.',
        is_error: true,
      })),
      { type: 'text', text },
    ];
    this.history.push({ role: 'user', content });
  }

  private async writeFeedback(setup: VivaSetup, feedback: VivaFeedback): Promise<void> {
    const links = new Map<string, string>();
    for (const source of this.book.all()) {
      const target = await this.ctx.app.linkTarget(source.path);
      const link = `[[${target}|${source.title.replace(/[[\]|]/g, ' ')}]]`;
      links.set(source.id, link);
      links.set(source.title, link);
    }
    const day = dayOf(this.now());
    await this.ctx.vault.ensureDir(CONVERSATIONS_FOLDER);
    const name = await this.ctx.vault.freeName(CONVERSATIONS_FOLDER, `${day} Viva practice`, '.md');
    const page = `${CONVERSATIONS_FOLDER}/${name}`;
    await this.ctx.vault.writeText(
      page,
      feedbackPage(setup, this.state.turns, feedback, day, links),
    );
    this.set({ phase: 'done', page });
  }
}
