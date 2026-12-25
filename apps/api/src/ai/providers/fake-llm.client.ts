import { detectLanguage, stemSet } from '../text';
import { type LlmReply } from '../reply-schema';
import { type LlmClient, type LlmRequest, type LlmResult } from './llm';

/**
 * Deterministic stand-in for Claude (AI_PROVIDER=fake): answers with the first sentences of the
 * knowledge chunk that shares the most words with the question. Lets the whole pipeline run in
 * tests and locally without a key. Tests can queue exact results with `enqueue`.
 */
export class FakeLlmClient implements LlmClient {
  readonly provider = 'fake' as const;
  private readonly queued: (LlmResult | Error)[] = [];
  readonly calls: LlmRequest[] = [];

  /** The next complete() returns this (or throws it) instead of the computed answer. */
  enqueue(result: LlmResult | Error | Partial<LlmReply>): void {
    if (result instanceof Error || 'kind' in result) {
      this.queued.push(result as LlmResult | Error);
      return;
    }
    this.queued.push({
      kind: 'ok',
      json: {
        reply: '',
        confidence: 0.9,
        handoff: false,
        reason: 'queued',
        language: 'ru',
        sources: [],
        ...result,
      },
      model: 'fake',
      usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0 },
      latencyMs: 1,
    });
  }

  reset(): void {
    this.queued.length = 0;
    this.calls.length = 0;
  }

  complete(request: LlmRequest): Promise<LlmResult> {
    this.calls.push(request);
    const next = this.queued.shift();
    if (next instanceof Error) return Promise.reject(next);
    if (next) return Promise.resolve({ ...next, model: request.model });
    return Promise.resolve(this.answer(request));
  }

  private answer(request: LlmRequest): LlmResult {
    const question = request.context?.question ?? '';
    const chunks = request.context?.chunks ?? [];
    const q = stemSet(question);
    let best: { id: string; content: string; overlap: number } | null = null;
    for (const chunk of chunks) {
      const c = stemSet(chunk.content);
      let overlap = 0;
      for (const s of q) if (c.has(s)) overlap += 1;
      if (!best || overlap > best.overlap) best = { ...chunk, overlap };
    }
    const ratio = best && q.size > 0 ? best.overlap / q.size : 0;
    const language = detectLanguage(question, 'ru');
    const usage = {
      inputTokens: Math.ceil((request.system.length + JSON.stringify(request.messages).length) / 4),
      outputTokens: 60,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    };
    const reply: LlmReply =
      best && best.overlap > 0
        ? {
            reply: firstSentences(best.content, 280),
            confidence: Math.min(0.95, 0.55 + ratio * 0.5),
            handoff: false,
            reason: 'fake: best overlapping chunk',
            language,
            sources: [best.id],
          }
        : {
            reply: '',
            confidence: 0.1,
            handoff: true,
            reason: 'fake: nothing in the knowledge matches',
            language,
            sources: [],
          };
    return { kind: 'ok', json: reply, model: request.model, usage, latencyMs: 1 };
  }
}

function firstSentences(text: string, max: number): string {
  const sentences = text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s/);
  let out = '';
  for (const s of sentences) {
    if (out && out.length + s.length + 1 > max) break;
    out = out ? `${out} ${s}` : s;
  }
  return out.slice(0, max);
}
