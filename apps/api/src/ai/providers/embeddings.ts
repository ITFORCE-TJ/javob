export type EmbeddingInputType = 'query' | 'document';

export interface EmbeddingsResult {
  vectors: number[][];
  tokens: number;
}

/** Turns text into vectors of EMBEDDING_DIMENSION numbers for knowledge search. */
export interface EmbeddingsClient {
  readonly provider: 'voyage' | 'fake';
  /** Stored next to each chunk: vectors from different models must never be compared. */
  readonly model: string;
  /**
   * Default minimum cosine similarity for a chunk to count as relevant. Different models give
   * different score ranges; KB_MIN_SCORE overrides it (tune with the eval set).
   */
  readonly defaultMinScore: number;
  embed(texts: string[], inputType: EmbeddingInputType): Promise<EmbeddingsResult>;
}

export const EMBEDDINGS_CLIENT = Symbol('EMBEDDINGS_CLIENT');

/** pgvector literal: '[0.1,0.2,...]'. */
export function toVectorLiteral(vector: number[]): string {
  return `[${vector.map((v) => (Number.isFinite(v) ? v : 0)).join(',')}]`;
}
