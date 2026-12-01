/**
 * A transgenic line plan and its progress as a PDF, for a weekly meeting:
 * the timeline, the step on hand with its cross and counts, and every step
 * with what was collected. Plain text and shapes on A4, so it prints well.
 */
import { formatGenotype, percent, type Genotype, type Marker } from './genetics';
import { stepCross, timeline } from './lineGuideData';
import type { LinePlan } from './lines';
import type { Stock } from './records';

/** `8 Dec 2026`, from `2026-12-08`. */
function longDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** `1 Dec`, from `2026-12-01`. */
function shortDay(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso)
    ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
    : iso;
}

/** A genotype on one line, without the wild-type chromosomes at the end. */
export function genotypeLine(genotype: Genotype): string {
  return formatGenotype(genotype).replace(/(\s;\s\+)+$/, '');
}

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 16;
const WIDTH = PAGE_W - MARGIN * 2;
const ACCENT: [number, number, number] = [47, 111, 87];
const MUTED: [number, number, number] = [110, 110, 110];
const LINE: [number, number, number] = [205, 205, 205];

export async function linePlanPdf(
  plan: LinePlan,
  stocks: readonly Stock[],
  markers: readonly Marker[],
  today: string,
): Promise<Uint8Array> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: false });
  let y = MARGIN;

  const room = (needed: number) => {
    if (y + needed > PAGE_H - MARGIN) {
      doc.addPage();
      y = MARGIN;
    }
  };
  const write = (
    text: string,
    options: {
      size?: number;
      bold?: boolean;
      colour?: [number, number, number] | undefined;
      indent?: number;
      gap?: number;
    } = {},
  ) => {
    const size = options.size ?? 10;
    const indent = options.indent ?? 0;
    doc.setFont('helvetica', options.bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(...(options.colour ?? [20, 20, 20]));
    const lines = doc.splitTextToSize(text, WIDTH - indent) as string[];
    const height = size * 0.42;
    for (const line of lines) {
      room(height + 1);
      doc.text(line, MARGIN + indent, y + height * 0.8);
      y += height + 0.6;
    }
    y += options.gap ?? 1;
  };
  const rule = () => {
    room(4);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.2);
    doc.line(MARGIN, y, PAGE_W - MARGIN, y);
    y += 3;
  };

  const line = timeline(plan, today);
  const next = plan.template ? -1 : plan.steps.findIndex((s) => !s.done);
  const done = plan.steps.filter((s) => s.done).length;

  write(plan.name || 'Line plan', { size: 17, bold: true, gap: 1 });
  write(
    `Progress on ${longDate(today)} · ${
      next < 0 ? 'plan complete' : `step ${String(next + 1)} of ${String(plan.steps.length)}`
    } · ${String(done)} of ${String(plan.steps.length)} complete · ${longDate(line.start)} to ${longDate(line.end)}`,
    { colour: MUTED, gap: 5 },
  );

  // The timeline: a bar per step along the dates, and a line for today.
  room(16);
  const barY = y;
  for (const s of line.steps) {
    const x = MARGIN + s.left * WIDTH;
    const w = Math.max(6, s.width * WIDTH - 0.8);
    if (s.state === 'done') doc.setFillColor(214, 232, 222);
    else if (s.state === 'now') doc.setFillColor(255, 255, 255);
    else doc.setFillColor(240, 240, 240);
    doc.setDrawColor(...(s.state === 'now' ? ACCENT : LINE));
    doc.setLineWidth(s.state === 'now' ? 0.6 : 0.2);
    doc.roundedRect(x, barY, w, 8, 1.2, 1.2, 'FD');
    doc.setFont('helvetica', s.state === 'now' ? 'bold' : 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 30, 30);
    doc.text(s.label, x + w / 2, barY + 5.3, { align: 'center', maxWidth: w - 1 });
  }
  if (line.today !== null && !plan.template) {
    const x = MARGIN + line.today * WIDTH;
    doc.setDrawColor(196, 64, 64);
    doc.setLineWidth(0.5);
    doc.line(x, barY - 2, x, barY + 10);
    doc.setFontSize(7);
    doc.setTextColor(196, 64, 64);
    doc.text('today', x + 0.8, barY - 0.6);
  }
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  doc.text(longDate(line.start), MARGIN, barY + 12);
  doc.text(longDate(line.end), PAGE_W - MARGIN, barY + 12, { align: 'right' });
  y = barY + 18;

  plan.steps.forEach((step, i) => {
    const when = line.steps[i];
    const current = i === next;
    room(18);
    rule();
    write(`Step ${String(i + 1)} · ${step.title}`, {
      size: current ? 12.5 : 11,
      bold: true,
      colour: current ? ACCENT : undefined,
      gap: 0.5,
    });
    const status = plan.template
      ? 'Template step'
      : step.done
        ? `Complete ${longDate(step.completedOn || when?.end || '')}`
        : current
          ? 'Next up'
          : 'Upcoming';
    write(
      `${status} · planned ${longDate(when?.start ?? '')} to ${longDate(when?.end ?? '')} · ${
        step.days === 1 ? '1 day' : `${String(step.days)} days`
      }`,
      { colour: MUTED, size: 9, gap: 2 },
    );

    const cross = stepCross(plan, i, stocks, markers);
    if (cross.mothers || cross.fathers) {
      const parent = (who: string, p: typeof cross.mothers) =>
        p
          ? `${who}: ${p.label}${p.genotype ? `   ${genotypeLine(p.genotype)}` : ''}`
          : `${who}: not planned`;
      write(parent('Virgin females', cross.mothers), { size: 9.5, indent: 2, gap: 0.3 });
      write(parent('Males', cross.fathers), { size: 9.5, indent: 2, gap: 0.8 });
      if (current && cross.offspring.length > 0) {
        write('Offspring expected:', { size: 9, colour: MUTED, indent: 2, gap: 0.2 });
        for (const p of cross.offspring)
          write(
            `${p.sex === 'female' ? 'Female' : 'Male'} ${percent(p.share)}   ${genotypeLine(p.genotype)}${
              p.markers.length ? `   (${p.markers.join(' ')})` : ''
            }`,
            { size: 9, indent: 6, gap: 0.2 },
          );
        y += 1;
      }
    }

    if (step.collections.length === 0) {
      write('No collection planned.', { size: 9, colour: MUTED, indent: 2 });
      return;
    }
    for (const c of step.collections) {
      const batches = (c.batches ?? [])
        .map((b) => `${shortDay(b.date)}: ${String(b.count)}`)
        .join(', ');
      const collected = c.actual
        ? `collected ${c.actual} (guide ${c.count})${batches ? `: ${batches}` : ''}${
            step.done && Number(c.actual) < Number(c.count)
              ? c.resolution === 'carry'
                ? ', rest carried'
                : c.note
                  ? `, ${c.note}`
                  : ''
              : ''
          }`
        : current
          ? `collected ____ (guide ${c.count})`
          : '';
      write(
        `${c.count} ${c.group.toLowerCase()} from ${c.source}${c.reason ? ` · ${c.reason}` : ''}${
          collected ? `  [${collected}]` : ''
        }`,
        { size: 9.5, indent: 2, gap: 0.6 },
      );
    }
  });

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) {
    doc.setPage(p);
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(`${plan.name} · page ${String(p)} of ${String(pages)}`, PAGE_W / 2, PAGE_H - 8, {
      align: 'center',
    });
  }
  return new Uint8Array(doc.output('arraybuffer'));
}
