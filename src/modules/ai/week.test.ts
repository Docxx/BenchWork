// @vitest-environment node
import { weekName, weekOf, weekRequest } from './week';

describe('the week to summarise', () => {
  it('runs Monday to Sunday, with the seven days ahead from today', () => {
    // Sunday 29 November 2026.
    expect(weekOf(new Date(2026, 10, 29, 20))).toEqual({
      monday: '2026-11-23',
      sunday: '2026-11-29',
      today: '2026-11-29',
      ahead: '2026-12-06',
    });
    // A Monday is the start of its own week.
    expect(weekOf(new Date(2026, 10, 30, 8)).monday).toBe('2026-11-30');
  });

  it('is named plainly, across a month end too', () => {
    expect(weekName(new Date(2026, 10, 25))).toBe('23 to 29 November');
    expect(weekName(new Date(2026, 11, 2))).toBe('30 November to 6 December');
  });

  it('asks straight away, with how to go about it kept out of sight', () => {
    const request = weekRequest(new Date(2026, 10, 25, 9));
    expect(request.edit).toBe(false);
    expect(request.label).toBe('Summarise my week');
    expect(request.brief).toBe('Summarise my week (23 to 29 November).');
    expect(request.question).toBe('Summarise my week, 2026-11-23 to 2026-11-29.');
    expect(request.guidance).toContain('changed since 2026-11-23');
    expect(request.guidance).toContain('Coming up, 2026-11-25 to 2026-12-02');
    expect(request.answer).toBeUndefined();
  });
});
