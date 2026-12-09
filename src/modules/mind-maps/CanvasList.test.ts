import { describe, expect, it } from 'vitest';
import type { DirEntry } from '@core/api';
import { groupCanvases, sortCanvases } from './CanvasList';

const entry = (path: string, modified: number): DirEntry => ({
  name: path.split('/').at(-1) ?? path,
  path,
  isDir: false,
  size: 100,
  modified,
});

describe('CanvasList sorting and grouping', () => {
  const items = [
    entry('Writing/Thesis/Mind maps/05 - Lipids.canvas.json', 300),
    entry('Writing/Thesis/Mind maps/01 - Introduction.canvas.json', 100),
    entry('Writing/Thesis/Mind maps/10 - Appendix.canvas.json', 200),
    entry('Mind maps/Research.canvas.json', 400),
  ];

  it('sorts canvases naturally by name so numbered thesis chapters stay in order', () => {
    expect(sortCanvases(items, 'name').map((c) => c.name)).toEqual([
      '01 - Introduction.canvas.json',
      '05 - Lipids.canvas.json',
      '10 - Appendix.canvas.json',
      'Research.canvas.json',
    ]);
  });

  it('sorts canvases by most recently modified when requested', () => {
    expect(sortCanvases(items, 'recent').map((c) => c.name)).toEqual([
      'Research.canvas.json',
      '05 - Lipids.canvas.json',
      '10 - Appendix.canvas.json',
      '01 - Introduction.canvas.json',
    ]);
  });

  it('groups canvases by folder while preserving item order within each group', () => {
    const groups = groupCanvases(sortCanvases(items, 'name'));
    expect(groups.map((g) => g.folder)).toEqual(['Mind maps', 'Writing › Thesis › Mind maps']);
    expect(groups[1]?.items.map((c) => c.name)).toEqual([
      '01 - Introduction.canvas.json',
      '05 - Lipids.canvas.json',
      '10 - Appendix.canvas.json',
    ]);
  });
});
