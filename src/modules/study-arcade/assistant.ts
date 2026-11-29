/**
 * "Make flashcards" with Morgan, on a page or a PDF: question and answer
 * cards from it, each linked back to where it came from. The person ticks
 * which to keep, and they go into a new or chosen study set, ready for
 * spaced repetition. Shown only while Morgan is on.
 */
import type { AssistantActionSpec, AssistantSuggestion, ModuleContext } from '@core/api';
import { newBank, newQuestion, parseBank, type Question } from './model';
import { SETS } from './DueCards';
import type { StudySession } from './session';

export interface Card {
  question: string;
  answer: string;
  /** Where in the source: a heading, or a PDF page number as digits. */
  where: string;
}

export const CARDS_SCHEMA = {
  type: 'object',
  properties: {
    cards: {
      type: 'array',
      description: 'The flashcards, in the order the source gives them, at most 20.',
      items: {
        type: 'object',
        properties: {
          question: { type: 'string', description: 'The front: one clear question.' },
          answer: {
            type: 'string',
            description: 'The back: the answer in one to three sentences.',
          },
          where: {
            type: 'string',
            description:
              'Where it comes from: the heading in a page, or the page number of a PDF as digits; "" if not known.',
          },
        },
        required: ['question', 'answer', 'where'],
        additionalProperties: false,
      },
    },
  },
  required: ['cards'],
  additionalProperties: false,
};

const str = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

export function parseCards(value: unknown): Card[] {
  const raw =
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)['cards']
      : null;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw
    .flatMap((r: unknown) => {
      if (typeof r !== 'object' || r === null) return [];
      const row = r as Record<string, unknown>;
      const question = str(row['question']);
      const answer = str(row['answer']);
      if (question === '' || answer === '' || seen.has(question.toLowerCase())) return [];
      seen.add(question.toLowerCase());
      return [{ question, answer, where: str(row['where']) }];
    })
    .slice(0, 20);
}

const nameOf = (path: string) => (path.split('/').pop() ?? path).replace(/\.(md|pdf)$/i, '');

/** Where a card links back to: the page and heading, or the PDF and page. */
export function sourceLink(path: string, where: string): string {
  const pdf = path.toLowerCase().endsWith('.pdf');
  const target = path.replace(/\.md$/i, '');
  if (pdf && /^\d+$/.test(where)) return `[[${path}#page=${where}]]`;
  if (!pdf && where !== '' && !/[[\]|#^]/.test(where)) return `[[${target}#${where}]]`;
  return `[[${pdf ? path : target}]]`;
}

function toQuestions(path: string, cards: readonly Card[]): Question[] {
  return cards.map((c) => ({
    ...newQuestion(),
    prompt: c.question,
    answer: c.answer,
    source: sourceLink(path, c.where),
  }));
}

const kept = (questions: readonly Question[]) =>
  // A new set starts with one blank question; it goes once cards come.
  questions.filter((q) => q.prompt.trim() !== '' || q.answer.trim() !== '');

/**
 * Adds cards to a set, or makes a new set; resolves to the set's path. The
 * set open in Study Arcade is changed there and saved, so edits not yet
 * saved are kept too.
 */
export async function addCards(
  ctx: ModuleContext,
  session: StudySession,
  set: string | { title: string },
  questions: readonly Question[],
): Promise<string> {
  await ctx.vault.ensureDir(SETS);
  if (typeof set !== 'string') {
    const bank = { ...newBank(), title: set.title, questions: [...questions] };
    return ctx.vault.createRecord(SETS, set.title, 'quiz', { ...bank });
  }
  if (session.state.path === set) {
    const bank = session.state.bank;
    session.edit({ ...bank, questions: [...kept(bank.questions), ...questions] });
    await session.save();
    return set;
  }
  const record = await ctx.vault.readRecord(set);
  if (record.error) throw new Error(record.error);
  const bank = parseBank(record.data);
  await ctx.vault.keepSnapshot(set);
  await ctx.vault.updateRecord(set, {
    ...bank,
    questions: [...kept(bank.questions), ...questions],
  });
  return set;
}

async function chooseSet(ctx: ModuleContext): Promise<string | null> {
  const files = (await ctx.vault.exists(SETS))
    ? (await ctx.vault.listDir(SETS)).filter((e) => e.name.endsWith('.quiz.yaml'))
    : [];
  if (files.length === 0) {
    ctx.app.notify('There is no study set yet. Add these as a new study set instead.');
    return null;
  }
  return ctx.app.choose({
    title: 'Add to a study set',
    label: 'Study set',
    options: files.map((f) => ({ value: f.path, label: f.name.replace(/\.quiz\.yaml$/i, '') })),
  });
}

export function cardsSuggestion(
  ctx: ModuleContext,
  session: StudySession,
  path: string,
  cards: readonly Card[],
): AssistantSuggestion {
  if (cards.length === 0) return { preview: 'Nothing here made a good flashcard.', choices: [] };
  const picked = (chosen: number[]) =>
    toQuestions(
      path,
      chosen.map((i) => cards[i]).filter((c): c is Card => c !== undefined),
    );
  const done = (set: string, count: number) => {
    // A new set shows in Study Arcade's list straight away.
    void session.refresh().catch(() => undefined);
    const title = (set.split('/').pop() ?? set).replace(/\.quiz\.yaml$/i, '');
    ctx.app.notify(
      `Added ${String(count)} card${count === 1 ? '' : 's'} to "${title}" in Study Arcade.`,
    );
  };
  return {
    preview: cards.map((c) => `- **${c.question}** ${c.answer}`).join('\n'),
    pick: { label: 'Make these cards', items: cards.map((c) => `${c.question} ${c.answer}`) },
    choices: [
      {
        label: 'Add as a new study set',
        async run(chosen) {
          const questions = picked(chosen);
          if (questions.length === 0) return null;
          const set = await addCards(ctx, session, { title: `${nameOf(path)} cards` }, questions);
          done(set, questions.length);
          return null;
        },
      },
      {
        label: 'Add to a study set…',
        async run(chosen) {
          const questions = picked(chosen);
          if (questions.length === 0) return null;
          const set = await chooseSet(ctx);
          if (set === null) return null;
          await addCards(ctx, session, set, questions);
          done(set, questions.length);
          return null;
        },
      },
    ],
  };
}

/** "Make flashcards" on a page or a PDF. */
export function flashcardsAction(
  ctx: ModuleContext,
  session: StudySession,
  where: 'page' | 'pdf',
): AssistantActionSpec {
  return {
    id: where === 'page' ? 'study-arcade.pageCards' : 'study-arcade.pdfCards',
    label: 'Make flashcards',
    where,
    shows: (target) => target.path.toLowerCase().endsWith(where === 'page' ? '.md' : '.pdf'),
    ask(target) {
      const name = nameOf(target.path);
      return {
        brief: `Make flashcards from "${name}".`,
        question: `Make flashcards from "${name}" for my viva and revision.`,
        guidance: [
          'Make question and answer flashcards from what is sent with this question, for a PhD student preparing for their viva: definitions, key findings with the evidence for them, methods and why they were chosen, and numbers worth knowing.',
          'Each card tests one thing. The question makes sense on its own, without the source beside it; the answer is one to three plain sentences. Leave out trivial details. Give where each comes from. At most 20 cards. UK English, no em dashes.',
        ].join('\n'),
        attach: [
          where === 'page'
            ? { kind: 'page', title: name, path: target.path }
            : { kind: 'pdf', title: name, path: target.path },
        ],
        answer: {
          describe: 'the flashcards',
          schema: CARDS_SCHEMA,
          use: (value) => cardsSuggestion(ctx, session, target.path, parseCards(value)),
        },
      };
    },
  };
}
