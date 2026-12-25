import { DEFAULT_HANDOFF_KEYWORDS, type HandoffReason, type Language } from '@javob/shared';
import {
  matchHandoffKeyword,
  matchTemplate,
  type MatchableTemplate,
} from '../templates/template-match';
import {
  buildSystemPrompt,
  buildUserMessage,
  type PromptChunk,
  type PromptHistoryItem,
} from './prompt';
import { type LlmClient, type LlmUsage, ZERO_USAGE } from './providers/llm';
import { LLM_REPLY_JSON_SCHEMA, llmReplySchema } from './reply-schema';
import { inventedNumbers } from './text';

/** After this many unusable AI answers in a row the conversation goes to an operator. */
export const MAX_AI_FAILURES_IN_ROW = 2;

export interface DecideInput {
  /** The customer's latest messages (a burst is answered together), joined by newlines. */
  latest: string;
  history: PromptHistoryItem[];
  language: Language;
  companyName: string;
  persona: string;
  model: string;
  confidenceThreshold: number;
  tenantHandoffKeywords: string[];
  templates: MatchableTemplate[];
  /** Unusable answers so far (conversation.ai_failures_in_row). */
  failuresInRow: number;
}

export interface DecideDeps {
  llm: LlmClient;
  search(text: string): Promise<PromptChunk[]>;
}

interface LlmFacts {
  model: string;
  usage: LlmUsage;
  latencyMs: number;
  confidence: number | null;
  chunkIds: string[];
  /** The model's own explanation (for the operator and ai_runs). */
  modelReason: string | null;
}

export type Decision =
  | { kind: 'reply'; source: 'template'; text: string; templateId: string; keyword: string }
  | ({ kind: 'reply'; source: 'llm'; text: string } & LlmFacts)
  | ({
      kind: 'handoff';
      source: 'rules' | 'llm';
      reason: HandoffReason;
      details: string;
    } & Partial<LlmFacts>)
  /** Unusable answer, not yet the limit: nothing is sent, the job runs once more. */
  | ({ kind: 'failure'; details: string } & LlmFacts);

/**
 * The AI reply decision, free of database and queue code so it can be unit-tested and run by the
 * eval: handoff keyword -> template -> knowledge search -> LLM -> checks.
 */
export async function decide(input: DecideInput, deps: DecideDeps): Promise<Decision> {
  const keyword = matchHandoffKeyword(input.latest, [
    ...DEFAULT_HANDOFF_KEYWORDS,
    ...input.tenantHandoffKeywords,
  ]);
  if (keyword) {
    return {
      kind: 'handoff',
      source: 'rules',
      reason: 'keyword',
      details: `Клиент написал «${keyword}»`,
    };
  }

  const template = matchTemplate(input.templates, input.latest, input.language);
  if (template) {
    return {
      kind: 'reply',
      source: 'template',
      text: template.body,
      templateId: template.template.id,
      keyword: template.keyword,
    };
  }

  // Search with a little context, so "а доставка?" after a product question still finds it.
  const recentCustomer = input.history
    .filter((h) => h.from === 'customer')
    .slice(-2)
    .map((h) => h.text);
  const chunks = await deps.search([...recentCustomer, input.latest].join('\n'));
  if (chunks.length === 0) {
    return {
      kind: 'handoff',
      source: 'rules',
      reason: 'no_knowledge',
      details: 'В базе знаний нет ничего по этому вопросу',
    };
  }

  const activeTemplates = input.templates
    .filter((t) => t.isActive)
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 8)
    .map((t) => ({
      title: t.title,
      body: (input.language === 'tg' ? t.bodyTg : t.bodyRu) ?? t.bodyRu ?? t.bodyTg ?? '',
    }))
    .filter((t) => t.body.trim());

  const result = await deps.llm.complete({
    model: input.model,
    system: buildSystemPrompt(input.companyName, input.persona),
    messages: buildUserMessage({
      history: input.history,
      latest: input.latest,
      chunks,
      templates: activeTemplates,
      language: input.language,
    }),
    schema: LLM_REPLY_JSON_SCHEMA,
    context: {
      question: input.latest,
      chunks: chunks.map((c) => ({ id: c.id, content: c.content })),
    },
  });
  const base: LlmFacts = {
    model: result.model,
    usage: result.usage ?? ZERO_USAGE,
    latencyMs: result.latencyMs,
    confidence: null,
    chunkIds: [],
    modelReason: null,
  };

  const parsed = result.kind === 'ok' ? llmReplySchema.safeParse(result.json) : null;
  if (!parsed?.success) {
    const details =
      result.kind === 'unusable' ? result.reason : 'Ответ модели не прошёл проверку формата';
    if (input.failuresInRow + 1 >= MAX_AI_FAILURES_IN_ROW) {
      return {
        kind: 'handoff',
        source: 'llm',
        reason: 'failures',
        details: `AI не смог ответить ${MAX_AI_FAILURES_IN_ROW} раза подряд (${details})`,
        ...base,
      };
    }
    return { kind: 'failure', details, ...base };
  }

  const out = parsed.data;
  const known = new Set(chunks.map((c) => c.id));
  const facts: LlmFacts = {
    ...base,
    confidence: out.confidence,
    chunkIds: out.sources.filter((id) => known.has(id)),
    modelReason: out.reason || null,
  };

  if (out.handoff || !out.reply.trim()) {
    return {
      kind: 'handoff',
      source: 'llm',
      reason: 'low_confidence',
      details: out.reason || 'AI решил передать вопрос специалисту',
      ...facts,
    };
  }
  if (out.confidence < input.confidenceThreshold) {
    return {
      kind: 'handoff',
      source: 'llm',
      reason: 'low_confidence',
      details: `Уверенность ${out.confidence.toFixed(2)} ниже порога ${input.confidenceThreshold}`,
      ...facts,
    };
  }
  const invented = inventedNumbers(out.reply, [
    ...chunks.map((c) => c.content),
    ...activeTemplates.map((t) => t.body),
    input.latest,
    ...input.history.map((h) => h.text),
  ]);
  if (invented.length > 0) {
    return {
      kind: 'handoff',
      source: 'llm',
      reason: 'low_confidence',
      details: `В ответе есть число, которого нет в базе знаний: ${invented.join(', ')}`,
      ...facts,
    };
  }
  return { kind: 'reply', source: 'llm', text: out.reply.trim(), ...facts };
}
