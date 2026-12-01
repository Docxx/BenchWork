/**
 * Vial labels for crosses, laid out like stock labels: the cross and vial in
 * bold, mother × father genotypes shrunk to fit, the day it was set up and its
 * temperature, initials, and a QR code that opens the cross when scanned.
 */
import {
  appLink,
  isShortCode,
  newShortCode,
  parseLabelDesign,
  type LabelDesign,
  type ModuleContext,
} from '@core/api';
import type { Cross, Stock } from './records';
import {
  LABEL_FOLDER,
  STUDIO,
  labelGenotype,
  labelInitials,
  savedDesigns,
  sendToPhone,
  stockLabelDesign,
} from './stockLabel';
import type { FlyStore } from './store';

/** `1 Dec 2026 · 25 °C`. */
function setUpLine(cross: Cross): string {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(cross.setUp)
    ? new Date(`${cross.setUp}T00:00:00`).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : cross.setUp;
  return [day, `${String(cross.temperature)} °C`].filter((s) => s !== '').join(' · ');
}

/** What a cross label fills in. */
export function crossLabelRow(
  cross: Cross,
  initials: string,
  code: string,
): Record<string, string> {
  const side = (genotype: string, name: string) =>
    genotype.trim() !== '' ? labelGenotype(genotype) : name.replace(/^\[\[|\]\]$/g, '') || '?';
  return {
    name: cross.name,
    genotype: `♀ ${side(cross.motherGenotype, cross.mother)} × ♂ ${side(cross.fatherGenotype, cross.father)}`,
    date: setUpLine(cross),
    initials,
    code,
    link: appLink('c', code),
  };
}

/** The stock label's layout, with the name shrinking to fit and the set-up day in place of today. */
export function crossLabelDesign(
  row: Record<string, string>,
  paper: LabelDesign | null,
): LabelDesign {
  const base = stockLabelDesign(
    { name: row['name'] ?? '', genotype: '' } as Stock,
    row['initials'] ?? '',
    row['code'] ?? '',
    paper,
  );
  return {
    ...base,
    name: `${row['name'] ?? 'Cross'} label`,
    folder: 'Fly crosses',
    data: row,
    elements: base.elements.map((e) =>
      e.kind !== 'text'
        ? e
        : e.text === '{name}'
          ? { ...e, fit: true }
          : e.text === '{today}'
            ? { ...e, text: '{date}', x: e.x - 12, width: e.width + 12 }
            : e,
    ),
  };
}

/** A cross's short code, given once and kept so labels already printed keep working. */
async function crossCode(store: FlyStore, cross: Cross): Promise<string> {
  if (isShortCode(cross.code)) return cross.code;
  const code = newShortCode();
  await store.update(cross.path, { code });
  return code;
}

/**
 * Prepares labels for crosses in Label Studio and opens them, one label per
 * cross, laid out on the paper last used. Nothing prints until asked.
 */
export async function makeCrossLabels(
  ctx: ModuleContext,
  store: FlyStore,
  crosses: readonly Cross[],
): Promise<void> {
  if (crosses.length === 0) throw new Error('There are no crosses to label.');
  if (!ctx.views.hasPageView(STUDIO))
    throw new Error('Turn on Label Studio in Settings, Modules, to make labels.');
  const initials = await labelInitials(ctx, store);
  if (initials === null) return;
  const rows: Record<string, string>[] = [];
  for (const cross of crosses)
    rows.push(crossLabelRow(cross, initials, await crossCode(store, cross)));
  const paper =
    (await savedDesigns(ctx))
      .filter((d) => d.savedAs !== 'printed')
      .sort((a, b) => (a.savedAt ?? '').localeCompare(b.savedAt ?? ''))
      .at(-1) ?? null;
  const [first] = rows;
  if (!first) return;
  const design: LabelDesign = {
    ...crossLabelDesign(first, paper),
    ...(rows.length > 1 ? { name: `Cross labels, ${String(rows.length)} vials`, rows } : {}),
  };
  const saved = parseLabelDesign(design);
  await ctx.vault.ensureDir(LABEL_FOLDER);
  await ctx.vault.writeText(
    `${LABEL_FOLDER}/${saved.id}.label.json`,
    JSON.stringify(saved, null, 2),
  );
  await sendToPhone(ctx, saved);
  await ctx.app.openView(STUDIO, saved.id);
}
