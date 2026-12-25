import { type LlmUsage } from './llm';

/**
 * Claude prices in USD per million tokens (platform.claude.com pricing, Dec 2026). Used only to
 * estimate ai_runs.cost_usd for tenant limits; the bill from Anthropic is the source of truth.
 */
const PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  'claude-opus-5-6': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5 },
  'claude-sonnet-5-6': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
  'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2 },
};

/** Estimated cost of one call; unknown models are priced like Opus so limits err on the safe side. */
export function estimateCostUsd(model: string, usage: LlmUsage): number {
  const p = PRICES[model] ?? PRICES['claude-opus-5-6']!;
  const cost =
    (usage.inputTokens * p.input +
      usage.cacheWriteTokens * p.input * 1.25 +
      usage.cacheReadTokens * p.cacheRead +
      usage.outputTokens * p.output) /
    1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

/** Models that accept the server-side `fallbacks` parameter (Haiku 5.5 does not). */
const FALLBACK_MODELS = new Set([
  'claude-opus-5-6',
  'claude-opus-5-5',
  'claude-opus-5',
  'claude-sonnet-5-6',
  'claude-sonnet-5-5',
  'claude-fable-5-2',
  'claude-fable-5-1',
]);

export function supportsServerFallback(model: string): boolean {
  return FALLBACK_MODELS.has(model);
}
