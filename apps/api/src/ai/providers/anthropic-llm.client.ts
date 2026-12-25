import Anthropic from '@anthropic-ai/sdk';
import { type LlmClient, type LlmRequest, type LlmResult, type LlmUsage } from './llm';
import { supportsServerFallback } from './pricing';

type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/**
 * Claude through the official SDK. Structured outputs force the reply into our JSON schema;
 * a refusal, an unmatched schema or a cut-off answer comes back as `unusable` (never sent).
 * On models that support it, a declined request is retried server-side on the model Anthropic
 * recommends (`fallbacks: "default"`).
 */
export class AnthropicLlmClient implements LlmClient {
  readonly provider = 'anthropic' as const;
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    private readonly options: { effort: Effort; timeoutMs: number; baseURL?: string },
  ) {
    // One SDK retry for connection errors and 429/5xx; the queue retries the job once more.
    this.client = new Anthropic({
      apiKey,
      timeout: options.timeoutMs,
      maxRetries: 1,
      ...(options.baseURL ? { baseURL: options.baseURL } : {}),
    });
  }

  async complete(request: LlmRequest): Promise<LlmResult> {
    const started = Date.now();
    const fallback = supportsServerFallback(request.model);
    const response = await this.client.beta.messages.create({
      model: request.model,
      // Thinking tokens count too; a short chat reply needs far less, this only avoids cut-offs.
      max_tokens: 8000,
      system: [{ type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }],
      messages: request.messages,
      output_config: {
        effort: this.options.effort,
        format: { type: 'json_schema', schema: request.schema },
      },
      ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
    });
    const latencyMs = Date.now() - started;
    const usage: LlmUsage = {
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: response.usage.cache_creation_input_tokens ?? 0,
    };
    const base = { model: response.model, usage, latencyMs };

    if (response.stop_reason !== 'end_turn') {
      return { kind: 'unusable', reason: `stop_reason=${response.stop_reason}`, ...base };
    }
    // Structured output: the JSON is in the last text block.
    const text = [...response.content].reverse().find((b) => b.type === 'text');
    if (!text || text.type !== 'text') return { kind: 'unusable', reason: 'empty reply', ...base };
    try {
      return { kind: 'ok', json: JSON.parse(text.text) as unknown, ...base };
    } catch {
      return { kind: 'unusable', reason: 'reply is not valid JSON', ...base };
    }
  }
}
