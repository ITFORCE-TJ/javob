import { describe, expect, it } from 'vitest';
import { isWithinWorkingHours, parseWorkingHours } from './working-hours';

const hours = {
  enabled: true,
  days: { '1': { from: '09:00', to: '18:00' }, '6': { from: '20:00', to: '02:00' } },
};

describe('isWithinWorkingHours', () => {
  // 2026-12-28 is a Monday; Dushanbe is UTC+5.
  it('uses the company time zone', () => {
    expect(isWithinWorkingHours(hours, 'Asia/Dushanbe', new Date('2026-12-28T05:00:00Z'))).toBe(
      true,
    ); // 10:00
    expect(isWithinWorkingHours(hours, 'Asia/Dushanbe', new Date('2026-12-28T13:30:00Z'))).toBe(
      false,
    ); // 18:30
    expect(isWithinWorkingHours(hours, 'Asia/Dushanbe', new Date('2026-12-29T05:00:00Z'))).toBe(
      false,
    ); // Tue off
  });

  it('handles ranges past midnight and switched-off hours', () => {
    expect(isWithinWorkingHours(hours, 'Asia/Dushanbe', new Date('2027-01-02T18:00:00Z'))).toBe(
      true,
    ); // Sat 23:00
    expect(isWithinWorkingHours({ enabled: false, days: {} }, 'Asia/Dushanbe')).toBe(true);
  });

  it('treats malformed settings as no hours', () => {
    expect(parseWorkingHours({ enabled: 'yes' })).toEqual({ enabled: false, days: {} });
    expect(parseWorkingHours({})).toEqual({ enabled: false, days: {} });
  });
});
