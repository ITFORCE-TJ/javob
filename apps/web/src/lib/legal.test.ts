import { describe, expect, it } from 'vitest';
import { formatLegalDate, legalInfo } from './legal';

describe('legal info', () => {
  it('reads the operator from the environment', () => {
    expect(
      legalInfo({ LEGAL_ENTITY_NAME: ' ООО «Пример» ', LEGAL_CONTACT_EMAIL: 'privacy@example.tj' }),
    ).toEqual({
      entity: 'ООО «Пример»',
      email: 'privacy@example.tj',
      updated: '2026-12-25',
    });
  });

  it('falls back when nothing is set', () => {
    const info = legalInfo({});
    expect(info.entity).toBe('владелец сервиса Javob');
    expect(info.email).toBeNull();
  });

  it('formats the date the Russian way', () => {
    expect(formatLegalDate('2026-12-25')).toBe('25.12.2026');
  });
});
