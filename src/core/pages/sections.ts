/**
 * Adding to one section of a page, such as "Bench notes" on a daily page,
 * without touching the rest of it.
 */

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;

/**
 * `text` with `markdown` at the end of the section under the heading
 * `heading` (matched ignoring case), before the next heading of the same or
 * a higher level. If there is no such heading, it is added at the end of
 * the page as a `## ` heading. Headings inside fenced code are ignored.
 */
export function addUnderHeading(text: string, heading: string, markdown: string): string {
  const addition = markdown.replace(/\s+$/, '');
  const lines = text.split('\n');
  const wanted = heading.trim().toLowerCase();
  let fenced = false;
  let start = -1;
  let level = 0;
  let end = lines.length;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) continue;
    const match = HEADING.exec(line);
    if (!match) continue;
    const depth = match[1]?.length ?? 0;
    if (start === -1) {
      if ((match[2] ?? '').toLowerCase() === wanted) {
        start = i;
        level = depth;
      }
    } else if (depth <= level) {
      end = i;
      break;
    }
  }

  if (start === -1) {
    const body = text.replace(/\s+$/, '');
    return `${body}${body === '' ? '' : '\n\n'}## ${heading.trim()}\n\n${addition}\n`;
  }
  // After the section's last non-blank line, with one blank line either side.
  let last = end - 1;
  while (last > start && (lines[last] ?? '').trim() === '') last -= 1;
  const before = lines.slice(0, last + 1);
  const after = lines.slice(end);
  const joined = [...before, '', addition];
  if (after.length > 0) joined.push('', ...after);
  const result = joined.join('\n');
  return result.endsWith('\n') ? result : `${result}\n`;
}
