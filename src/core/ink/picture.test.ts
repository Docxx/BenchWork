// @vitest-environment node
import type { InkStroke } from './inkFile';
import { PICTURE_MAX_SIDE, pictureFrame } from './picture';

const line = (x1: number, y1: number, x2: number, y2: number): InkStroke => ({
  id: `${String(x1)}-${String(y1)}`,
  tool: 'pen',
  colour: '#1d2725',
  width: 2,
  points: [
    [x1, y1, 0.5, 0],
    [x2, y2, 0.5, 10],
  ],
});

describe('drawing strokes as a picture', () => {
  it('crops to the writing with a margin, and draws small writing larger', () => {
    const frame = pictureFrame([line(100, 100, 200, 120)]);
    expect(frame?.scale).toBe(2);
    expect(frame?.x).toBeLessThan(100);
    expect(frame?.y).toBeLessThan(100);
    expect(frame?.width).toBeGreaterThan(200);
  });

  it('keeps a large drawing within the longest side it is read at', () => {
    const frame = pictureFrame([line(0, 0, 4000, 1000)]);
    expect(frame?.width).toBeLessThanOrEqual(PICTURE_MAX_SIDE);
    expect(frame?.height).toBeLessThan(frame?.width ?? 0);
    expect(frame?.scale).toBeLessThan(1);
  });

  it('has nothing to draw without strokes', () => {
    expect(pictureFrame([])).toBeNull();
  });
});
