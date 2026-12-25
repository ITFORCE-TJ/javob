import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import { ENV } from '../config/config.module';
import { type Env } from '../config/env';
import { AnthropicLlmClient } from './providers/anthropic-llm.client';
import { type EmbeddingsClient } from './providers/embeddings';
import { FakeEmbeddingsClient } from './providers/fake-embeddings.client';
import { FakeLlmClient } from './providers/fake-llm.client';
import { type LlmClient } from './providers/llm';
import { VoyageEmbeddingsClient } from './providers/voyage-embeddings.client';

/**
 * The configured AI providers (AI_PROVIDER, EMBEDDINGS_PROVIDER). `null` means switched off:
 * new conversations go to operators and knowledge documents cannot be indexed.
 */
@Injectable()
export class AiProviders {
  readonly llm: LlmClient | null;
  readonly embeddings: EmbeddingsClient | null;
  readonly defaultModel: string;
  readonly minScore: number;

  constructor(@Inject(ENV) env: Env) {
    const logger = new Logger(AiProviders.name);
    this.defaultModel = env.AI_MODEL;
    this.llm =
      env.AI_PROVIDER === 'anthropic'
        ? new AnthropicLlmClient(env.ANTHROPIC_API_KEY!, {
            effort: env.AI_EFFORT,
            timeoutMs: env.AI_TIMEOUT_MS,
          })
        : env.AI_PROVIDER === 'fake'
          ? new FakeLlmClient()
          : null;
    this.embeddings =
      env.EMBEDDINGS_PROVIDER === 'voyage'
        ? new VoyageEmbeddingsClient(env.VOYAGE_API_KEY!, env.EMBEDDING_MODEL, env.VOYAGE_API_URL)
        : env.EMBEDDINGS_PROVIDER === 'fake'
          ? new FakeEmbeddingsClient()
          : null;
    this.minScore = env.KB_MIN_SCORE ?? this.embeddings?.defaultMinScore ?? 0.5;
    if (
      env.NODE_ENV === 'production' &&
      (this.llm?.provider === 'fake' || this.embeddings?.provider === 'fake')
    ) {
      logger.warn(
        'Fake AI providers are on in production: AI answers are not real. Use anthropic/voyage or off.',
      );
    }
  }

  /** AI can answer only when both the LLM and knowledge search are configured. */
  get available(): boolean {
    return this.llm !== null && this.embeddings !== null;
  }
}

@Global()
@Module({ providers: [AiProviders], exports: [AiProviders] })
export class AiProvidersModule {}
