import { describe, expect, it } from 'vitest';
import { chunkText, cleanText, CHUNK_MAX_CHARS } from './chunking';

describe('chunkText', () => {
  it('keeps a short document in one chunk', () => {
    const chunks = chunkText('Мы работаем с 9 до 18.\n\nДоставка по Душанбе бесплатно.');
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.content).toContain('Доставка по Душанбе');
    expect(chunks[0]!.tokens).toBeGreaterThan(0);
  });

  it('splits a long document within the size limit with overlap', () => {
    const paragraph = 'Диван «Бахор» удобный и прочный. '.repeat(30);
    const text = Array.from({ length: 8 }, (_, i) => `Раздел ${i + 1}. ${paragraph}`).join('\n\n');
    const chunks = chunkText(text);
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) expect(c.content.length).toBeLessThanOrEqual(CHUNK_MAX_CHARS * 1.2);
    expect(chunks.map((c) => c.content).join(' ')).toContain('Раздел 8.');
  });

  it('cuts one giant line too', () => {
    const chunks = chunkText('а'.repeat(10_000));
    expect(chunks.length).toBeGreaterThan(4);
  });

  it('returns nothing for empty text', () => {
    expect(chunkText('  \n\n ')).toEqual([]);
    expect(cleanText('a \t b\r\n\n\n\nc')).toBe('a b\n\nc');
  });
});
