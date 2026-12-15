/** Where cards sit and which sides an arrow joins. Shared by the board and its PDF. */

import { SIDES, type Side } from './canvasStyle';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The box around all the items, or null for an empty canvas. */
export function boundsOf(items: readonly Box[]): Box | null {
  if (items.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const i of items) {
    x0 = Math.min(x0, i.x);
    y0 = Math.min(y0, i.y);
    x1 = Math.max(x1, i.x + i.width);
    y1 = Math.max(y1, i.y + i.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Which sides of two cards an arrow joins: the ones facing each other. */
export function facingSides(from: Box, to: Box): { source: Side; target: Side } {
  const dx = to.x + to.width / 2 - (from.x + from.width / 2);
  const dy = to.y + to.height / 2 - (from.y + from.height / 2);
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? { source: 'right', target: 'left' } : { source: 'left', target: 'right' };
  }
  return dy >= 0 ? { source: 'bottom', target: 'top' } : { source: 'top', target: 'bottom' };
}

/** The dot on one side of a card, where an arrow meets it. */
export function sideAnchor(box: Box, side: Side): { x: number; y: number } {
  const midX = box.x + box.width / 2;
  const midY = box.y + box.height / 2;
  switch (side) {
    case 'top':
      return { x: midX, y: box.y };
    case 'bottom':
      return { x: midX, y: box.y + box.height };
    case 'left':
      return { x: box.x, y: midY };
    case 'right':
      return { x: box.x + box.width, y: midY };
  }
}

/** Which way a side faces, as a unit step out of the card. */
export function sideStep(side: Side): { x: number; y: number } {
  switch (side) {
    case 'top':
      return { x: 0, y: -1 };
    case 'bottom':
      return { x: 0, y: 1 };
    case 'left':
      return { x: -1, y: 0 };
    case 'right':
      return { x: 1, y: 0 };
  }
}

/** Reads a side written in a file, or null. */
export function asSide(value: unknown): Side | null {
  return typeof value === 'string' && (SIDES as readonly string[]).includes(value)
    ? (value as Side)
    : null;
}
