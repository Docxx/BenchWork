/**
 * "Summarise my week": only when the person asks, Morgan gathers what was
 * done this week and what is coming up, using the tools of whichever
 * modules are on. Nothing is sent or scheduled by itself.
 */
import type { AssistantRun } from '@core/api';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const iso = (d: Date) =>
  `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const shift = (d: Date, days: number) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);

/** This week, Monday to Sunday, and the seven days from today, as `YYYY-MM-DD`. */
export function weekOf(now: Date): {
  monday: string;
  sunday: string;
  today: string;
  ahead: string;
} {
  const monday = shift(now, -((now.getDay() + 6) % 7));
  return {
    monday: iso(monday),
    sunday: iso(shift(monday, 6)),
    today: iso(now),
    ahead: iso(shift(now, 7)),
  };
}

/** "23 to 29 November", or "30 November to 6 December". */
export function weekName(now: Date): string {
  const monday = shift(now, -((now.getDay() + 6) % 7));
  const sunday = shift(monday, 6);
  return monday.getMonth() === sunday.getMonth()
    ? `${String(monday.getDate())} to ${String(sunday.getDate())} ${MONTHS[sunday.getMonth()] ?? ''}`
    : `${String(monday.getDate())} ${MONTHS[monday.getMonth()] ?? ''} to ${String(sunday.getDate())} ${MONTHS[sunday.getMonth()] ?? ''}`;
}

export function weekRequest(now: Date = new Date()): AssistantRun {
  const week = weekOf(now);
  return {
    label: 'Summarise my week',
    edit: false,
    brief: `Summarise my week (${weekName(now)}).`,
    question: `Summarise my week, ${week.monday} to ${week.sunday}.`,
    guidance: [
      `Today is ${week.today}. Use the tools to gather the week; leave out any part whose tool is not there, without saying so.`,
      `- What I did: pages and records changed since ${week.monday} (list_items with that day), reading the daily pages and lab notes among them; protocol runs started, finished or left open; meetings held.`,
      `- Still open: tasks overdue, runs left open, and follow-ups from this week's meetings not yet done.`,
      `- Coming up, ${week.today} to ${week.ahead}: tasks due, fly stocks due a flip, run steps, meetings and other deadlines.`,
      '- Papers: references and paper notes added or read this week, and any I noted to read but have not.',
      'Write it short, to read in a minute: "## " headings for Done, Still open, Coming up and Papers, only those with something in them, and "- " lines under each with dates and [[note]] links. End with one line on what most needs doing next. No preamble. UK English, no em dashes.',
    ].join('\n'),
  };
}
