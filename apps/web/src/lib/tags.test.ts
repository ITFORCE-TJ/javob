import { MAX_TAG_LENGTH, MAX_TAGS } from '@javob/shared';
import { describe, expect, it } from 'vitest';
import { addTag, normalizeTag, removeTag } from './tags';

describe('tags', () => {
  it('normalizeTag trims, collapses spaces and cuts long tags', () => {
    expect(normalizeTag('  VIP   клиент ')).toBe('VIP клиент');
    expect(normalizeTag('x'.repeat(60))).toHaveLength(MAX_TAG_LENGTH);
  });

  it('addTag skips empty and duplicate tags', () => {
    expect(addTag(['vip'], '  ')).toEqual({ tags: ['vip'], error: null });
    expect(addTag(['Опт'], 'опт')).toEqual({ tags: ['Опт'], error: null });
    expect(addTag(['vip'], ' опт ')).toEqual({ tags: ['vip', 'опт'], error: null });
  });

  it('addTag stops at the limit', () => {
    const full = Array.from({ length: MAX_TAGS }, (_, i) => `t${i}`);
    const result = addTag(full, 'new');
    expect(result.tags).toHaveLength(MAX_TAGS);
    expect(result.error).toContain(String(MAX_TAGS));
  });

  it('removeTag', () => {
    expect(removeTag(['a', 'b'], 'a')).toEqual(['b']);
  });
});
