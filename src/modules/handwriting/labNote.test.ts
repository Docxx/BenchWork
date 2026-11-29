// @vitest-environment node
import type { InkStroke, ModuleContext } from '@core/api';
import {
  LAB_NOTE_SCHEMA,
  labNoteAction,
  noteMarkdown,
  parseLabNote,
  question,
  writtenOn,
  type LabNote,
} from './labNote';

const stroke = (id: string, tool: 'pen' | 'highlighter' = 'pen'): InkStroke => ({
  id,
  tool,
  colour: '#1d2725',
  width: 2,
  points: [
    [10, 10, 0.5, 0],
    [40, 20, 0.5, 8],
  ],
});

const NOTE: LabNote = {
  sections: {
    plan: '',
    bench_notes: 'Flipped [[Drs-GFP]] into fresh food.',
    experiments: '- 25 °C, 2 h heat shock',
    tomorrow: '- [ ] Score [unclear: GFP?] larvae',
  },
  unclear: ['GFP?'],
};

function fakeCtx(options: { strokes?: InkStroke[]; read?: string | null } = {}) {
  const pictured: InkStroke[][] = [];
  const appended: { path: string; markdown: string; under: string | undefined }[] = [];
  const created: { folder: string; title: string; body: string | undefined }[] = [];
  const days: string[] = [];
  const ctx = {
    ink: {
      read: (path: string) =>
        Promise.resolve(
          path.endsWith('.ink.json')
            ? { strokes: options.strokes ?? [], recognisedText: options.read ?? null }
            : null,
        ),
      picture: (strokes: readonly InkStroke[]) => {
        pictured.push([...strokes]);
        return { mediaType: 'image/png' as const, data: 'UE5H', width: 10, height: 10 };
      },
    },
    vault: {
      fileInfo: () => Promise.resolve({ size: 1, modified: new Date(2026, 10, 3, 15).getTime() }),
    },
    app: {
      openPage: () => 'Lab/Bench.md',
      linkTarget: (path: string) => Promise.resolve(path.replace(/\.md$/, '')),
      dayPage: (day: string) => {
        days.push(day);
        return Promise.resolve(`Daily/2026-11/${day}.md`);
      },
      appendToPage: (path: string, markdown: string, opts?: { under?: string }) => {
        appended.push({ path, markdown, under: opts?.under });
        return Promise.resolve();
      },
      createPage: (folder: string, title: string, _type: unknown, content?: { body?: string }) => {
        created.push({ folder, title, body: content?.body });
        return Promise.resolve(`${folder}/${title}.md`);
      },
    },
  } as unknown as ModuleContext;
  return { ctx, pictured, appended, created, days };
}

describe('handwriting to a lab note', () => {
  it('asks for an answer every object of which is closed, as strict tools need', () => {
    expect(LAB_NOTE_SCHEMA.additionalProperties).toBe(false);
    expect(LAB_NOTE_SCHEMA.required).toEqual(Object.keys(LAB_NOTE_SCHEMA.properties));
  });

  it('reads the answer, and lays the note out by section', () => {
    expect(parseLabNote({ plan: '', bench_notes: '', experiments: '', tomorrow: '' })).toBeNull();
    const note = parseLabNote({ ...NOTE.sections, unclear: ['GFP?', 3, ''] });
    expect(note?.unclear).toEqual(['GFP?']);
    expect(noteMarkdown(NOTE, 'From [[Lab/Bench]].')).toBe(
      [
        '## Bench notes',
        '',
        'Flipped [[Drs-GFP]] into fresh food.',
        '',
        '## Experiments',
        '',
        '- 25 °C, 2 h heat shock',
        '',
        '## Tomorrow',
        '',
        '- [ ] Score [unclear: GFP?] larvae',
        '',
        'From [[Lab/Bench]].',
      ].join('\n'),
    );
  });

  it("dates the note by the daily page, else the drawing's name, else its file time", () => {
    const made = 'attachments/Ink 2026-11-02 101500 ab12.ink.json';
    expect(writtenOn(made, 'Daily/2026-11/2026-11-05.md', null)).toBe('2026-11-05');
    expect(writtenOn(made, 'Lab/Bench.md', null)).toBe('2026-11-02');
    expect(writtenOn('a/Sketch.ink.json', null, new Date(2026, 10, 3, 15).getTime())).toBe(
      '2026-11-03',
    );
  });

  it('passes on what the device read, as a guide only', () => {
    expect(question('2026-11-03', 'Lab/Bench.md', 'flipd drs gfp')).toContain(
      'It can be wrong, so go by the picture:\nflipd drs gfp',
    );
    expect(question('2026-11-03', null, null)).not.toContain('device read');
    expect(question('2026-11-03', null, null)).toContain('3 November 2026');
  });

  it('sends a picture of the writing only, or just the strokes chosen', async () => {
    const { ctx, pictured } = fakeCtx({
      strokes: [stroke('a'), stroke('b'), stroke('h', 'highlighter')],
      read: 'flipped',
    });
    const action = labNoteAction(ctx);
    expect(action.shows?.({ path: 'Lab/attachments/Ink 1.ink.json' })).toBe(true);
    expect(action.shows?.({ path: 'Lab/Bench.md' })).toBe(false);

    const all = await action.ask({ path: 'Lab/attachments/Ink 1.ink.json' });
    expect(pictured[0]?.map((s) => s.id)).toEqual(['a', 'b']);
    expect(all.attach?.[0]).toMatchObject({
      kind: 'image',
      title: 'Handwriting, 3 November 2026',
      path: 'Lab/attachments/Ink 1.ink.json',
    });
    expect(all.question).toContain('in the page "Lab/Bench.md"');
    expect(all.question).toContain('flipped');

    const some = await action.ask({
      path: 'Lab/attachments/Ink 1.ink.json',
      data: { strokes: ['b'], page: 'Lab/Other.md' },
    });
    expect(pictured[1]?.map((s) => s.id)).toEqual(['b']);
    // What the device read was for the whole drawing, so it is left out.
    expect(some.question).not.toContain('flipped');
    expect(some.question).toContain('Lab/Other.md');

    await expect(
      labNoteAction(fakeCtx({ strokes: [] }).ctx).ask({ path: 'x.ink.json' }),
    ).rejects.toThrow('no writing');
  });

  it("adds the note to that day's page by section, or as a new page", async () => {
    const { ctx, appended, created, days } = fakeCtx({ strokes: [stroke('a')] });
    const request = await labNoteAction(ctx).ask({ path: 'Lab/attachments/Ink 1.ink.json' });
    const offered = await request.answer?.use({ ...NOTE.sections, unclear: NOTE.unclear });
    expect(offered?.check).toEqual(['GFP?']);
    expect(offered?.choices.map((c) => c.label)).toEqual(['Add to lab note', 'Add as a new page']);

    expect(await offered?.choices[0]?.run([])).toBe('Daily/2026-11/2026-11-03.md');
    expect(days).toEqual(['2026-11-03']);
    expect(appended.map((a) => a.under)).toEqual(['Bench notes', 'Experiments', 'Tomorrow']);
    expect(appended[0]?.markdown).toBe(
      'Flipped [[Drs-GFP]] into fresh food.\n\nWritten by hand in [[Lab/Bench]].',
    );

    expect(await offered?.choices[1]?.run([])).toBe('Lab/Lab note 2026-11-03.md');
    expect(created[0]?.body).toContain('## Bench notes');
    expect(created[0]?.body).toContain('Written by hand in [[Lab/Bench]].');

    expect(() => request.answer?.use({ plan: '' })).toThrow('empty');
  });
});
