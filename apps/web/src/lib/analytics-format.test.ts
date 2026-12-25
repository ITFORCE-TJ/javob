import { describe, expect, it } from 'vitest';
import { barPercent, dayLabel, labelIndexes, niceMax, parsePeriod } from './analytics-format';

describe('analytics-format', () => {
  it('parsePeriod accepts only known periods', () => {
    expect(parsePeriod('30')).toBe('30');
    expect(parsePeriod(['90', '1'])).toBe('90');
    expect(parsePeriod('5')).toBe('7');
    expect(parsePeriod(undefined)).toBe('7');
  });

  it('niceMax rounds up to 1-2-5 steps', () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(1)).toBe(1);
    expect(niceMax(3)).toBe(5);
    expect(niceMax(7)).toBe(10);
    expect(niceMax(12)).toBe(20);
    expect(niceMax(48)).toBe(50);
    expect(niceMax(51)).toBe(100);
    expect(niceMax(200)).toBe(200);
  });

  it('barPercent', () => {
    expect(barPercent(5, 10)).toBe(50);
    expect(barPercent(0, 10)).toBe(0);
    expect(barPercent(5, 0)).toBe(0);
    expect(barPercent(20, 10)).toBe(100);
  });

  it('dayLabel reads the date without time zone shifts', () => {
    expect(dayLabel('2026-12-05')).toBe('5 дек');
    expect(dayLabel('2026-01-31')).toBe('31 янв');
    expect(dayLabel('bad')).toBe('bad');
  });

  it('labelIndexes keeps the first and the last', () => {
    expect(labelIndexes(0)).toEqual([]);
    expect(labelIndexes(3)).toEqual([0, 1, 2]);
    const many = labelIndexes(90);
    expect(many.length).toBeLessThanOrEqual(7);
    expect(many[0]).toBe(0);
    expect(many.at(-1)).toBe(89);
  });
});
