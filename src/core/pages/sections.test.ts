// @vitest-environment node
import { addUnderHeading } from './sections';

const DAY = [
  '# Monday 3 November 2026',
  '',
  '## Plan',
  '',
  '- [ ] First task',
  '',
  '## Bench notes',
  '',
  'Set up crosses.',
  '',
  '',
  '## Experiments',
  '',
].join('\n');

describe('adding to a section', () => {
  it('goes at the end of the section, before the next heading', () => {
    expect(addUnderHeading(DAY, 'bench notes', 'Flipped Rack 2.')).toBe(
      [
        '# Monday 3 November 2026',
        '',
        '## Plan',
        '',
        '- [ ] First task',
        '',
        '## Bench notes',
        '',
        'Set up crosses.',
        '',
        'Flipped Rack 2.',
        '',
        '## Experiments',
        '',
      ].join('\n'),
    );
  });

  it('goes under an empty last section', () => {
    expect(addUnderHeading(DAY, 'Experiments', '- Toll readout')).toMatch(
      /## Experiments\n\n- Toll readout\n$/,
    );
  });

  it('keeps subheadings inside the section, and skips headings in code', () => {
    const text =
      '## Bench notes\n\n### Morning\n\nA\n\n```\n## Not a heading\n```\n\n## Tomorrow\n';
    expect(addUnderHeading(text, 'Bench notes', 'B')).toBe(
      '## Bench notes\n\n### Morning\n\nA\n\n```\n## Not a heading\n```\n\nB\n\n## Tomorrow\n',
    );
  });

  it('adds the heading at the end when the page has none', () => {
    expect(addUnderHeading('# Plan\n\nText\n', 'Bench notes', 'New')).toBe(
      '# Plan\n\nText\n\n## Bench notes\n\nNew\n',
    );
    expect(addUnderHeading('', 'Bench notes', 'New')).toBe('## Bench notes\n\nNew\n');
  });
});
