/** One message of the conversation sent to the model. Customer text is always quoted data. */
export interface LlmMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface LlmRequest {
  model: string;
  /** Stable part (rules + company persona): cached by the provider where it can. */
  system: string;
  messages: LlmMessage[];
  /** JSON schema the answer must follow (structured outputs). */
  schema: Record<string, unknown>;
  /**
   * What the prompt was built from. Real providers ignore it (it is already in the prompt); the
   * fake provider answers from it so tests and local runs behave sensibly without a key.
   */
  context?: { question: string; chunks: { id: string; content: string }[] };
}

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export type LlmResult =
  | { kind: 'ok'; json: unknown; model: string; usage: LlmUsage; latencyMs: number }
  /**
   * The call worked but gave nothing usable (refusal, schema not met, cut off). Counts as an AI
   * failure: the second one in a row hands the conversation over.
   */
  | { kind: 'unusable'; reason: string; model: string; usage: LlmUsage; latencyMs: number };

/**
 * The only way the app talks to an LLM. Network errors and timeouts throw (the ai-reply job is
 * retried once, then the conversation goes to an operator).
 */
export interface LlmClient {
  readonly provider: 'anthropic' | 'fake';
  complete(request: LlmRequest): Promise<LlmResult>;
}

export const LLM_CLIENT = Symbol('LLM_CLIENT');

export const ZERO_USAGE: LlmUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};
