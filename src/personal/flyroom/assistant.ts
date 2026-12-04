/**
 * What Morgan can look up in Fly room: stocks, flips due, crosses under way,
 * the progeny of a cross, and transgenic line plans. Every tool only reads;
 * Morgan suggests, and the person changes records in Fly room.
 */
import type {
  AssistantActionSpec,
  AssistantToolResult,
  AssistantToolSpec,
  ModuleContext,
} from '@core/api';
import { cross, formatGenotype, parseGenotype, percent } from './genetics';
import { combine, describeScheme, designScheme, isScheme } from './scheme';
import { scheduleLine } from './lines';
import type { Cross, Stock } from './records';
import { addDays, steps } from './schedule';
import { today, type FlyStore } from './store';
import { orthologTool, type GeneData } from './genes';

const words = (query: string) =>
  query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w !== '');

const stringInput = (input: Record<string, unknown>, key: string) => {
  const value = input[key];
  return typeof value === 'string' ? value.trim() : '';
};

const numberInput = (input: Record<string, unknown>, key: string, fallback: number) => {
  const value = input[key];
  return typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : fallback;
};

/** When a stock is next due a flip, or null if it has no flip schedule. */
export function flipDue(stock: Stock): string | null {
  if (stock.flipEvery === null || !/^\d{4}-\d{2}-\d{2}$/.test(stock.lastFlipped)) return null;
  return addDays(stock.lastFlipped, stock.flipEvery);
}

function describeStock(stock: Stock): string {
  const due = flipDue(stock);
  return [
    `${stock.name}: ${stock.genotype || 'genotype not recorded'}`,
    [
      stock.location && `kept at ${stock.location}`,
      `status ${stock.status}`,
      stock.source && `from ${stock.source}${stock.number ? ` #${stock.number}` : ''}`,
      stock.lastFlipped && `last flipped ${stock.lastFlipped}`,
      due && `next flip due ${due}`,
      stock.tags.length > 0 && `tags ${stock.tags.join(', ')}`,
      stock.lethal.length > 0 && `lethal in two copies: ${stock.lethal.join(', ')}`,
      stock.code && `label ${stock.code}`,
    ]
      .filter(Boolean)
      .join('; '),
    stock.notes && `Notes: ${stock.notes}`,
  ]
    .filter(Boolean)
    .join('\n');
}

const source = (record: { path: string; name: string }) => ({
  path: record.path,
  title: record.name,
});

/** Stocks matching every word, in name, genotype, place, source, tags, code or notes. */
export function findStocks(stocks: readonly Stock[], query: string): Stock[] {
  const wanted = words(query);
  return stocks.filter((s) => {
    const haystack = [
      s.name,
      s.genotype,
      s.location,
      s.source,
      s.number,
      s.code,
      s.flybase,
      s.notes,
      ...s.tags,
    ]
      .join(' ')
      .toLowerCase();
    return wanted.every((w) => haystack.includes(w));
  });
}

function crossSummary(c: Cross, timings: Parameters<typeof steps>[2]): string {
  const next = steps(c.setUp, c.temperature, timings).find(
    (s) => s.id !== 'collect' && !c.done.includes(s.id),
  );
  return [
    `${c.name} (${c.status}, set up ${c.setUp || 'not yet'} at ${String(c.temperature)} °C)`,
    `Mother: ${c.mother ? `${c.mother} ` : ''}${c.motherGenotype}`,
    `Father: ${c.father ? `${c.father} ` : ''}${c.fatherGenotype}`,
    c.wanted && `Wanted: ${c.wanted}`,
    c.purpose && `Purpose: ${c.purpose}`,
    next && `Next: ${next.title} on ${next.date}`,
    c.notes && `Notes: ${c.notes}`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** Fly room's tools, read from the store as it is now. */
export function flyTools(ctx: ModuleContext, store: FlyStore): AssistantToolSpec[] {
  // Only records the assistant may see: none from private folders.
  const snap = () => {
    const all = store.snapshot();
    const seen = (r: { path: string }) => ctx.assistant.readable(r.path);
    return {
      ...all,
      stocks: all.stocks.filter(seen),
      crosses: all.crosses.filter(seen),
      lines: all.lines.filter(seen),
    };
  };
  const result = (text: string, records: { path: string; name: string }[]): AssistantToolResult =>
    records.length > 0 ? { text, sources: records.map(source) } : { text };

  return [
    {
      id: 'flyroom.findStock',
      title: 'Find fly stocks',
      description:
        'Finds fly stocks whose name, genotype, location, source, stock number, tags, label code or notes contain all the words given. Use it for questions like "which stocks carry CyO" or "where is Drs-GFP kept". Returns each stock with its genotype, place, status and flip dates.',
      input: {
        query: { type: 'string', description: 'Words to match, such as "CyO" or "Drs GFP".' },
        limit: { type: 'number', description: 'Most stocks to give, 1 to 40. Default 15.' },
      },
      required: ['query'],
      run: (input) => {
        const query = stringInput(input, 'query');
        const limit = Math.max(1, Math.min(numberInput(input, 'limit', 15), 40));
        const found = findStocks(snap().stocks, query);
        if (found.length === 0)
          return Promise.resolve({ text: `No fly stock matches "${query}".` });
        const shown = found.slice(0, limit);
        const more =
          found.length > shown.length
            ? `\n\n${String(found.length - shown.length)} more match.`
            : '';
        return Promise.resolve(result(shown.map(describeStock).join('\n\n') + more, shown));
      },
    },
    {
      id: 'flyroom.flipsDue',
      title: 'Stocks due a flip',
      description:
        'Lists living fly stocks whose next flip is due within the given number of days from today, or overdue, soonest first.',
      input: {
        within_days: { type: 'number', description: 'Days ahead to look, 0 to 60. Default 7.' },
      },
      run: (input) => {
        const days = Math.max(0, Math.min(numberInput(input, 'within_days', 7), 60));
        const until = addDays(today(), days);
        const due = snap()
          .stocks.filter((s) => s.status !== 'Dead')
          .map((s) => ({ stock: s, due: flipDue(s) }))
          .filter((d): d is { stock: Stock; due: string } => d.due !== null && d.due <= until)
          .sort((a, b) => a.due.localeCompare(b.due));
        if (due.length === 0)
          return Promise.resolve({ text: `No stock is due a flip by ${until}.` });
        return Promise.resolve(
          result(
            due
              .map(
                (d) =>
                  `${d.stock.name}: due ${d.due}${d.due < today() ? ' (overdue)' : ''}${d.stock.location ? `, at ${d.stock.location}` : ''}`,
              )
              .join('\n'),
            due.map((d) => d.stock),
          ),
        );
      },
    },
    {
      id: 'flyroom.crosses',
      title: 'Crosses',
      description:
        'Lists fly crosses with their parents, temperature, what is wanted from them and their next step. By default only crosses under way (planned, set up or collecting).',
      input: {
        query: { type: 'string', description: 'Words to match in the cross, or "" for all.' },
        include_finished: { type: 'boolean', description: 'Include done and failed crosses.' },
      },
      run: (input) => {
        const finished = input['include_finished'] === true;
        const wanted = words(stringInput(input, 'query'));
        const crosses = snap()
          .crosses.filter((c) => finished || (c.status !== 'Done' && c.status !== 'Failed'))
          .filter((c) => {
            const text = [c.name, c.motherGenotype, c.fatherGenotype, c.wanted, c.purpose, c.notes]
              .join(' ')
              .toLowerCase();
            return wanted.every((w) => text.includes(w));
          })
          .slice(0, 25);
        if (crosses.length === 0) return Promise.resolve({ text: 'No cross matches.' });
        const timings = snap().settings.timings;
        return Promise.resolve(
          result(crosses.map((c) => crossSummary(c, timings)).join('\n\n'), crosses),
        );
      },
    },
    {
      id: 'flyroom.workOutCross',
      title: 'Work out a cross',
      description:
        'Works out the progeny of a fly cross with Mendelian genetics: each surviving kind with its share, the markers it shows, and kinds that die and why, using the balancers and markers set up in Fly room. Genotypes are written chromosome by chromosome: X ; 2 ; 3 ; 4, with the two copies split by "/", such as "w1118 ; Sco/CyO ; +". A stock name can be given instead of a genotype.',
      input: {
        mother: { type: 'string', description: "The mother's genotype, or a stock's name." },
        father: { type: 'string', description: "The father's genotype, or a stock's name." },
      },
      required: ['mother', 'father'],
      run: (input) => {
        const stocks = snap().stocks;
        const used: Stock[] = [];
        const genotypeOf = (value: string) => {
          const stock = stocks.find((s) => s.name.toLowerCase() === value.toLowerCase());
          if (stock) used.push(stock);
          return stock?.genotype || value;
        };
        const mother = genotypeOf(stringInput(input, 'mother'));
        const father = genotypeOf(stringInput(input, 'father'));
        if (mother === '' || father === '') return Promise.resolve({ text: 'Give both parents.' });
        const { settings } = snap();
        const lethal = used.flatMap((s) => s.lethal);
        const outcome = cross(parseGenotype(mother), parseGenotype(father), {
          markers: settings.markers,
          lethal,
        });
        const lines = [
          `Mother: ${formatGenotype(parseGenotype(mother))}`,
          `Father: ${formatGenotype(parseGenotype(father))}`,
          '',
          'Surviving progeny:',
          ...outcome.progeny.map(
            (p) =>
              `- ${p.sex}: ${formatGenotype(p.genotype)}, ${percent(p.share)}${p.markers.length ? `, shows ${p.markers.join(' ')}` : ', no dominant markers'}`,
          ),
        ];
        if (outcome.dead.length > 0) {
          lines.push(
            '',
            'Die:',
            ...outcome.dead.map(
              (d) =>
                `- ${d.sex}: ${formatGenotype(d.genotype)}, ${percent(d.share)} of eggs (${d.why})`,
            ),
          );
        }
        if (outcome.notes.length > 0)
          lines.push('', 'Notes:', ...outcome.notes.map((n) => `- ${n}`));
        return Promise.resolve(result(lines.join('\n'), used));
      },
    },
    {
      id: 'flyroom.linePlans',
      title: 'Transgenic line plans',
      description:
        'Gives transgenic line plans: their steps in order with dates, the flies to collect at each (how many, of what, from where, and why), and which steps are done. Use it to check a plan or list the stocks it needs.',
      input: {
        query: { type: 'string', description: 'Words in the plan\'s name, or "" for all.' },
      },
      run: (input) => {
        const wanted = words(stringInput(input, 'query'));
        const lines = snap()
          .lines.filter((l) => wanted.every((w) => l.name.toLowerCase().includes(w)))
          .slice(0, 8);
        if (lines.length === 0) return Promise.resolve({ text: 'No line plan matches.' });
        const text = lines
          .map((plan) =>
            [
              `${plan.name}${plan.template ? ' (template)' : ''}, starting ${plan.start || 'not set'}`,
              ...scheduleLine(plan).map(({ step, start, end }) =>
                [
                  `- ${step.title || 'Step'}: ${start} to ${end}${step.done ? `, done ${step.completedOn ?? ''}` : ''}`,
                  ...step.collections.map(
                    (c) =>
                      `  - collect ${c.count} ${c.group} from ${c.source || 'not given'}${c.reason ? `, for ${c.reason}` : ''}`,
                  ),
                ].join('\n'),
              ),
            ].join('\n'),
          )
          .join('\n\n');
        return Promise.resolve(result(text, lines));
      },
    },
    {
      id: 'flyroom.designScheme',
      title: 'Design a cross scheme',
      description:
        'Works out how to get from the fly stocks in the collection to a target genotype, or how to put two lines together. Give either a target genotype, or two stock names. It gives the generations, each cross, the markers to score at every step, the steps no marker can settle (with the PCR or progeny test needed), and whether the two alleles have to be recombined onto one chromosome instead of assorting. Use it for "can I combine these two lines", "how many generations would this take" or "why does this need a recombination screen".',
      input: {
        target: {
          type: 'string',
          description:
            'The target genotype, such as "UAS-Tl.10b ; UAS-PGRP-LC.a". Leave out when giving two lines.',
        },
        first_line: { type: 'string', description: 'A stock name or number to combine.' },
        second_line: { type: 'string', description: 'The other stock name or number.' },
        temperature: { type: 'number', description: 'Degrees, 18, 25 or 29. Default 25.' },
      },
      run: (input) => {
        const { stocks, settings } = snap();
        const options = {
          markers: settings.markers,
          timings: settings.timings,
          temperature: numberInput(input, 'temperature', 25),
        };
        const named = (query: string) =>
          query.trim() === '' ? undefined : (findStocks(stocks, query)[0] ?? undefined);
        const a = named(stringInput(input, 'first_line'));
        const b = named(stringInput(input, 'second_line'));
        const target = stringInput(input, 'target');

        if (a && b) {
          const found = combine(a, b, stocks, options);
          const lines = [
            found.route === 'assortment'
              ? `${a.name} and ${b.name} assort freely.`
              : `${a.name} and ${b.name} need a recombination screen.`,
            found.why,
            ...(found.reverse ? [`Cross this way round: ${found.reverse.why}`] : []),
            ...found.notes,
            '',
            isScheme(found.scheme) ? describeScheme(found.scheme) : found.scheme.reason,
          ];
          return Promise.resolve(result(lines.join('\n'), [a, b]));
        }
        if (target === '')
          return Promise.resolve({
            text: 'Give a target genotype, or two stock names to put together.',
          });
        const scheme = designScheme(target, stocks, options);
        if (!isScheme(scheme)) return Promise.resolve({ text: scheme.reason });
        const others =
          scheme.alternatives.length > 0
            ? `\n\nOther routes: ${scheme.alternatives
                .map(
                  (r) =>
                    `${String(r.generations)} generations with ${String(r.confirmations)} step(s) that cannot be scored by sight`,
                )
                .join('; ')}.`
            : '';
        return Promise.resolve({ text: describeScheme(scheme) + others });
      },
    },
  ];
}

/** "Check this cross" on a cross, and "Which stocks do I need?" on a line plan. */
export function flyActions(store: FlyStore): AssistantActionSpec[] {
  return [
    {
      id: 'flyroom.checkCross',
      label: 'Check this cross',
      where: 'flycross',
      shows: (target) => target.path.toLowerCase().endsWith('.flycross.yaml'),
      ask(target) {
        const found = store.snapshot().crosses.find((c) => c.path === target.path);
        if (!found) throw new Error('This cross could not be found.');
        return {
          brief: `Check the cross "${found.name}".`,
          question: [
            'Check this fly cross of mine before I set it up or go on with it:',
            '',
            crossSummary(found, store.snapshot().settings.timings),
            '',
            "Work out the cross with the tools, using the parents' stocks where they are named. Say whether it gives the flies wanted, and how to pick them out by their markers. Flag any problems, with the reason: a balancer or marker that cannot be followed, a lethal combination, a transgene or allele on a different chromosome than in the stock records, or timing. If it looks right, say so briefly. Do not change anything; say what you suggest.",
          ].join('\n'),
        };
      },
    },
    {
      id: 'flyroom.explainScheme',
      label: 'Explain the genetics',
      where: 'flyline',
      shows: (target) => target.path.toLowerCase().endsWith('.flyline.yaml'),
      ask(target) {
        const plan = store.snapshot().lines.find((l) => l.path === target.path);
        if (!plan) throw new Error('This line plan could not be found.');
        return {
          brief: `Explain the genetics of "${plan.name}".`,
          question: [
            `Explain the genetics of my transgenic line plan "${plan.name}" in plain words.`,
            '',
            'Read the plan with the line plan tool, then run the cross scheme tool on the same target so you are working from the engine and not from memory. Go generation by generation: what each cross is for, which marker picks the right flies out, and why. Say plainly at each step whether a marker settles it or whether only PCR or a progeny test can, and why the marker runs out. If two alleles are on the same chromosome, say that a recombination screen is unavoidable and roughly how many lines that means. Point out anything in the plan that the engine disagrees with, with the reason. Do not change anything.',
          ].join('\n'),
        };
      },
    },
    {
      id: 'flyroom.stocksForLine',
      label: 'Which stocks do I need?',
      where: 'flyline',
      shows: (target) => target.path.toLowerCase().endsWith('.flyline.yaml'),
      ask(target) {
        const plan = store.snapshot().lines.find((l) => l.path === target.path);
        if (!plan) throw new Error('This line plan could not be found.');
        return {
          brief: `Which stocks does "${plan.name}" need?`,
          question: [
            `Which fly stocks do I need for my transgenic line plan "${plan.name}"?`,
            '',
            'Read the plan with the line plan tool. For each step, list the flies to collect and the stock in my collection each should come from, with where it is kept and when it is next due a flip. Say plainly which needed stocks I do not have, and any that are dead, weak or in quarantine.',
          ].join('\n'),
        };
      },
    },
  ];
}

/** Gives Morgan Fly room's tools and options; harmless while no assistant is on. */
export function registerFlyTools(ctx: ModuleContext, store: FlyStore, genes: GeneData): void {
  for (const tool of flyTools(ctx, store)) ctx.assistant.register(tool);
  ctx.assistant.register(orthologTool(genes));
  for (const action of flyActions(store)) ctx.assistant.action(action);
}
