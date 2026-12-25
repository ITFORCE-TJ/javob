import { describe, expect, it } from 'vitest';
import { EMBEDDING_DIMENSION } from '@javob/shared';
import { FakeEmbeddingsClient } from './fake-embeddings.client';
import { estimateCostUsd, supportsServerFallback } from './pricing';

const cos = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i]!, 0);

describe('FakeEmbeddingsClient', () => {
  it('gives normalized vectors where related texts are closer', async () => {
    const e = new FakeEmbeddingsClient();
    const { vectors } = await e.embed(
      [
        'Доставка по Душанбе бесплатно',
        'сколько стоит доставка по Душанбе?',
        'Гарантия на мебель 12 месяцев',
      ],
      'document',
    );
    const [doc, q, other] = vectors as [number[], number[], number[]];
    expect(doc).toHaveLength(EMBEDDING_DIMENSION);
    expect(cos(doc, doc)).toBeCloseTo(1, 5);
    expect(cos(doc, q)).toBeGreaterThan(cos(other, q));
    expect(cos(doc, q)).toBeGreaterThan(e.defaultMinScore);
  });
});

describe('pricing', () => {
  it('estimates cost per million tokens', () => {
    const usage = {
      inputTokens: 1_000_000,
      outputTokens: 100_000,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    };
    expect(estimateCostUsd('claude-haiku-5-5', usage)).toBeCloseTo(0.15, 6);
    expect(estimateCostUsd('claude-opus-5-6', usage)).toBeCloseTo(6, 6);
    expect(estimateCostUsd('unknown-model', usage)).toBeCloseTo(6, 6);
  });

  it('knows which models take server-side fallbacks', () => {
    expect(supportsServerFallback('claude-opus-5-6')).toBe(true);
    expect(supportsServerFallback('claude-haiku-5-5')).toBe(false);
  });
});
