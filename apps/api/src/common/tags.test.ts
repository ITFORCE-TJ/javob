import { describe, expect, it } from 'vitest';
import { normalizeTags, tagsSchema } from './tags';

describe('normalizeTags', () => {
  it('trims, collapses spaces and drops empty and repeated tags', () => {
    expect(normalizeTags(['  VIP ', 'vip', 'опт  клиент', '', 'Опт клиент'])).toEqual([
      'VIP',
      'опт клиент',
    ]);
  });

  it('keeps at most 20 tags of 40 characters', () => {
    const many = Array.from({ length: 30 }, (_, i) => `t${i}`);
    expect(normalizeTags(many)).toHaveLength(20);
    expect(normalizeTags(['x'.repeat(60)])[0]).toHaveLength(40);
  });

  it('schema rejects absurd input and normalizes the rest', () => {
    expect(tagsSchema.safeParse(Array(50).fill('a')).success).toBe(false);
    expect(tagsSchema.parse([' a ', 'A'])).toEqual(['a']);
  });
});
