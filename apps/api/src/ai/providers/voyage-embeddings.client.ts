import { EMBEDDING_DIMENSION } from '@javob/shared';
import {
  type EmbeddingInputType,
  type EmbeddingsClient,
  type EmbeddingsResult,
} from './embeddings';

interface VoyageResponse {
  data?: { embedding?: number[]; index?: number }[];
  usage?: { total_tokens?: number };
  detail?: string;
}

/** At most this many texts per request (Voyage allows 1000; smaller batches fail less at once). */
const BATCH = 128;

/**
 * Voyage AI embeddings (POST /v1/embeddings). voyage-4 is multilingual and returns 1024 numbers,
 * the size of kb_chunks.embedding. Documents and questions are embedded with different
 * input_type values, as Voyage recommends for retrieval.
 */
export class VoyageEmbeddingsClient implements EmbeddingsClient {
  readonly provider = 'voyage' as const;
  readonly defaultMinScore = 0.5;

  constructor(
    private readonly apiKey: string,
    readonly model: string,
    private readonly baseUrl: string,
    private readonly timeoutMs = 20_000,
  ) {}

  async embed(texts: string[], inputType: EmbeddingInputType): Promise<EmbeddingsResult> {
    const vectors: number[][] = [];
    let tokens = 0;
    for (let i = 0; i < texts.length; i += BATCH) {
      const batch = texts.slice(i, i + BATCH);
      const result = await this.request(batch, inputType);
      vectors.push(...result.vectors);
      tokens += result.tokens;
    }
    return { vectors, tokens };
  }

  private async request(input: string[], inputType: EmbeddingInputType): Promise<EmbeddingsResult> {
    const response = await fetch(`${this.baseUrl}/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({
        input,
        model: this.model,
        input_type: inputType,
        output_dimension: EMBEDDING_DIMENSION,
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const body = (await response.json().catch(() => ({}))) as VoyageResponse;
    if (!response.ok) {
      // The key is never part of the message.
      throw new Error(
        `Voyage embeddings failed: HTTP ${response.status} ${body.detail ?? ''}`.trim(),
      );
    }
    const data = [...(body.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    if (data.length !== input.length)
      throw new Error('Voyage returned a different number of vectors');
    const vectors = data.map((d) => {
      if (!Array.isArray(d.embedding) || d.embedding.length !== EMBEDDING_DIMENSION) {
        throw new Error(
          `Voyage returned a vector of the wrong size (expected ${EMBEDDING_DIMENSION})`,
        );
      }
      return d.embedding;
    });
    return { vectors, tokens: body.usage?.total_tokens ?? 0 };
  }
}
