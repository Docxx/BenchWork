import { render, screen } from '@testing-library/react';
import { CrossDates } from './CrossDates';
import { steps } from './schedule';

describe('a cross’s dates at a glance', () => {
  it('marks the flip, the first hatch, the collecting window and today along the cross', () => {
    const timetable = steps('2026-11-22', 25);
    render(
      <CrossDates setUp="2026-11-22" timetable={timetable} done={['flip']} today="2026-12-01" />,
    );
    const figure = screen.getByRole('figure', { name: 'Cross dates' });
    for (const words of [
      'Set up 22 Nov',
      'Flip 25 Nov',
      'Hatch 2 Dec',
      'Last day 10 Dec',
      'today',
      'Collect',
    ])
      expect(figure.textContent).toContain(words);
    const today = figure.querySelector<HTMLElement>('.fly-cross-dates-today');
    // 9 of 19 days in: 22 Nov to the day after 10 Dec.
    expect(parseFloat(today?.style.left ?? '')).toBeCloseTo((9 / 19) * 100);
    expect(figure.querySelector('.fly-cross-dates-mark.done')?.textContent).toBe('Flip');
  });

  it('leaves today off once the cross is over, and draws nothing without a set-up date', () => {
    const timetable = steps('2026-11-22', 25);
    const { container, rerender } = render(
      <CrossDates setUp="2026-11-22" timetable={timetable} done={[]} today="2027-02-01" />,
    );
    expect(container.querySelector('.fly-cross-dates-today')).toBeNull();
    rerender(<CrossDates setUp="" timetable={[]} done={[]} today="2026-12-01" />);
    expect(container.querySelector('.fly-cross-dates')).toBeNull();
  });
});
