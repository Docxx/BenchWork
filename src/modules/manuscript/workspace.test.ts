import { describe, expect, it, vi } from 'vitest';
import type { DirEntry, ModuleContext } from '@core/api';
import {
  canvasLabel,
  countCitations,
  findCanvasPaths,
  readChapterSummaries,
  saveSectionLinks,
} from './workspace';

const entry = (path: string, isDir = false): DirEntry => ({
  name: path.split('/').at(-1) ?? path,
  path,
  isDir,
  size: 100,
  modified: 100,
});

describe('manuscript workspace helpers', () => {
  it('formats canvas labels and counts Pandoc citations', () => {
    expect(canvasLabel('Writing/Thesis/Mind maps/01 - Introduction.canvas.json')).toBe(
      '01 - Introduction',
    );
    expect(countCitations('See [@smith2024] and [@jones2023; @doe2025].')).toBe(2);
    expect(countCitations('Plain prose without citations.')).toBe(0);
  });

  it('finds vault canvases sorted naturally by name', async () => {
    const folders: Record<string, DirEntry[]> = {
      '': [entry('Writing', true), entry('.benchwork', true)],
      Writing: [
        entry('Writing/02 - Methods.canvas.json'),
        entry('Writing/01 - Intro.canvas.json'),
        entry('Writing/Notes.md'),
      ],
    };
    const ctx = {
      vault: {
        listDir: vi.fn((folder: string) => Promise.resolve(folders[folder] ?? [])),
      },
    } as unknown as ModuleContext;
    expect(await findCanvasPaths(ctx)).toEqual([
      'Writing/01 - Intro.canvas.json',
      'Writing/02 - Methods.canvas.json',
    ]);
  });

  it('reads chapter summaries including targets, status, mind map and citations', async () => {
    const setPageProperties = vi.fn(() => Promise.resolve());
    const ctx = {
      app: {
        pageProperties: vi.fn(() =>
          Promise.resolve({
            status: 'drafting',
            wordTarget: '5000',
            mindMap: 'Writing/01 - Intro.canvas.json',
            evidence: ['[[Evidence/A.md]]', '[[Evidence/B.md]]'],
            analyses: ['[[Analysis/Run1.md]]'],
          }),
        ),
        setPageProperties,
      },
    } as unknown as ModuleContext;

    const summaries = await readChapterSummaries(ctx, [
      {
        target: 'Intro',
        path: 'Writing/Sections/Intro.md',
        title: 'Intro',
        words: 1200,
        text: 'Body text [@smith2024].',
      },
      {
        target: 'Missing',
        path: null,
        title: 'Missing',
        words: 0,
        text: '',
      },
    ]);
    expect(summaries[0]).toMatchObject({
      status: 'drafting',
      wordTarget: 5000,
      mindMap: 'Writing/01 - Intro.canvas.json',
      evidenceCount: 2,
      analysesCount: 1,
      citationsCount: 1,
    });
    expect(summaries[1]?.status).toBe('missing');

    await saveSectionLinks(ctx, 'Writing/Sections/Intro.md', {
      aim: 'Frame the question',
      status: 'drafting',
      wordTarget: '5000',
      mindMap: 'Writing/01 - Intro.canvas.json',
      evidence: ['Evidence/A.md'],
      analyses: [],
    });
    expect(setPageProperties).toHaveBeenCalledWith('Writing/Sections/Intro.md', {
      aim: 'Frame the question',
      status: 'drafting',
      wordTarget: '5000',
      mindMap: 'Writing/01 - Intro.canvas.json',
      evidence: ['[[Evidence/A.md]]'],
      analyses: [],
    });
  });
});
