import { TENANT_SLUG_PATTERN } from '@javob/shared';
import { describe, expect, it } from 'vitest';
import { slugify, withSuffix } from './slug';

describe('slugify', () => {
  it('transliterates Russian and Tajik', () => {
    expect(slugify('Бахор Мебель')).toBe('bakhor-mebel');
    expect(slugify('Ҷавоб Ғизо Қурутоб')).toBe('javob-ghizo-qurutob');
    expect(slugify('ITFORCE.tj')).toBe('itforce-tj');
  });

  it('always returns a valid slug', () => {
    for (const name of ['!!', 'Я', 'Очень длинное название компании которое не помещается']) {
      expect(slugify(name)).toMatch(TENANT_SLUG_PATTERN);
    }
  });

  it('withSuffix stays valid', () => {
    expect(withSuffix(slugify('Очень длинное название компании'), 'a1b2')).toMatch(
      TENANT_SLUG_PATTERN,
    );
  });
});
