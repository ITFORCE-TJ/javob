import { EMBEDDING_DIMENSION } from '@javob/shared';
import { stem, words } from '../text';
import {
  type EmbeddingInputType,
  type EmbeddingsClient,
  type EmbeddingsResult,
} from './embeddings';

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Deterministic embeddings for tests and local runs without a key: hashed word stems and
 * character trigrams. Texts that share words land close together; it knows nothing about
 * meaning, so never use it with real customers.
 */
export class FakeEmbeddingsClient implements EmbeddingsClient {
  readonly provider = 'fake' as const;
  readonly model = 'fake-hash-1024';
  readonly defaultMinScore = 0.2;

  embed(texts: string[], _inputType: EmbeddingInputType): Promise<EmbeddingsResult> {
    return Promise.resolve({
      vectors: texts.map((t) => this.vector(t)),
      tokens: texts.reduce((sum, t) => sum + Math.ceil(t.length / 4), 0),
    });
  }

  private vector(text: string): number[] {
    const v = new Array<number>(EMBEDDING_DIMENSION).fill(0);
    const add = (feature: string, weight: number) => {
      const h = fnv1a(feature);
      v[h % EMBEDDING_DIMENSION]! += h & 0x80000000 ? -weight : weight;
    };
    for (const w of words(text)) {
      add(`w:${stem(w)}`, 1);
      const padded = ` ${w} `;
      for (let i = 0; i + 3 <= padded.length; i += 1) add(`t:${padded.slice(i, i + 3)}`, 0.3);
    }
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
    return v.map((x) => x / norm);
  }
}
