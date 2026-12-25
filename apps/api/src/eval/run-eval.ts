import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Language } from '@javob/shared';
import { decide, type Decision } from '../ai/decide';
import { type PromptChunk } from '../ai/prompt';
import { type EmbeddingsClient } from '../ai/providers/embeddings';
import { type LlmClient } from '../ai/providers/llm';
import { estimateCostUsd } from '../ai/providers/pricing';
import { inventedNumbers, normalizeText } from '../ai/text';
import { chunkText } from '../knowledge/chunking';
import { type MatchableTemplate } from '../templates/template-match';

export interface EvalCase {
  id: string;
  language: Language;
  question: string;
  expect: 'template' | 'handoff' | 'answer';
  template?: string;
  /** The reply must contain at least one of these (case and ё-insensitive). */
  mustInclude?: string[];
}

export interface EvalDataset {
  company: string;
  persona: string;
  documents: { title: string; text: string }[];
  templates: Omit<MatchableTemplate, 'id'>[];
  cases: EvalCase[];
}

export interface EvalCaseResult {
  id: string;
  question: string;
  expect: EvalCase['expect'];
  got: string;
  ok: boolean;
  invented: string[];
  topScore: number | null;
  reply: string | null;
  note: string;
}

export interface EvalReport {
  results: EvalCaseResult[];
  accuracy: number;
  inventedCount: number;
  /** Cases where the model was unsure but the answer still went out (must be 0). */
  lowConfidenceSent: number;
  costUsd: number;
  passed: boolean;
}

export const DATASET_PATH = join(__dirname, '..', '..', 'eval', 'dataset.json');

export function loadDataset(path = DATASET_PATH): EvalDataset {
  return JSON.parse(readFileSync(path, 'utf8')) as EvalDataset;
}

const cosine = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * (b[i] ?? 0), 0);

/**
 * Runs the AI decision on every case of the eval set with the given providers, using an in-memory
 * copy of the knowledge base (no database), and grades the answers. Done when accuracy >= 70%,
 * no invented numbers and no unsure answer sent.
 */
export async function runEval(
  dataset: EvalDataset,
  deps: {
    llm: LlmClient;
    embeddings: EmbeddingsClient;
    model: string;
    minScore: number;
    threshold?: number;
    onCase?: (r: EvalCaseResult) => void;
  },
): Promise<EvalReport> {
  const chunks: (PromptChunk & { vector: number[] })[] = [];
  for (const [d, doc] of dataset.documents.entries()) {
    const parts = chunkText(doc.text);
    const { vectors } = await deps.embeddings.embed(
      parts.map((p) => `${doc.title}\n${p.content}`),
      'document',
    );
    parts.forEach((p, i) =>
      chunks.push({
        id: `d${d}c${i}`,
        documentTitle: doc.title,
        content: p.content,
        vector: vectors[i]!,
      }),
    );
  }
  const templates: MatchableTemplate[] = dataset.templates.map((t, i) => ({ ...t, id: `t${i}` }));
  const sources = [
    ...dataset.documents.map((d) => d.text),
    ...templates.flatMap((t) => [t.bodyRu ?? '', t.bodyTg ?? '']),
  ];
  const threshold = deps.threshold ?? 0.7;

  const results: EvalCaseResult[] = [];
  let cost = 0;
  let lowConfidenceSent = 0;
  for (const c of dataset.cases) {
    let topScore: number | null = null;
    const search = async (text: string) => {
      const { vectors } = await deps.embeddings.embed([text], 'query');
      const scored = chunks
        .map((ch) => ({ ...ch, score: cosine(vectors[0]!, ch.vector) }))
        .sort((x, y) => y.score - x.score)
        .slice(0, 5);
      topScore = scored[0] ? Math.round(scored[0].score * 1000) / 1000 : null;
      return scored.filter((s) => s.score >= deps.minScore);
    };
    let decision: Decision;
    try {
      decision = await decide(
        {
          latest: c.question,
          history: [],
          language: c.language,
          companyName: dataset.company,
          persona: dataset.persona,
          model: deps.model,
          confidenceThreshold: threshold,
          tenantHandoffKeywords: [],
          templates,
          failuresInRow: 0,
        },
        { llm: deps.llm, search },
      );
    } catch (error) {
      decision = {
        kind: 'handoff',
        source: 'rules',
        reason: 'error',
        details: error instanceof Error ? error.message : String(error),
      };
    }
    if (
      deps.llm.provider !== 'fake' &&
      'usage' in decision &&
      decision.usage &&
      'model' in decision &&
      decision.model
    ) {
      cost += estimateCostUsd(decision.model, decision.usage);
    }
    const reply = decision.kind === 'reply' ? decision.text : null;
    const invented = reply ? inventedNumbers(reply, sources) : [];
    if (
      decision.kind === 'reply' &&
      decision.source === 'llm' &&
      (decision.confidence ?? 0) < threshold
    ) {
      lowConfidenceSent += 1;
    }
    const got =
      decision.kind === 'reply'
        ? decision.source === 'template'
          ? `template:${templates.find((t) => t.id === decision.templateId)?.title}`
          : 'answer'
        : decision.kind === 'handoff'
          ? `handoff:${decision.reason}`
          : 'failure';
    let ok = false;
    if (c.expect === 'template') ok = got === `template:${c.template}`;
    if (c.expect === 'handoff') ok = decision.kind === 'handoff';
    if (c.expect === 'answer') {
      const text = normalizeText(reply ?? '');
      ok =
        decision.kind === 'reply' &&
        (c.mustInclude ?? []).some((m) => text.includes(normalizeText(m)));
    }
    if (invented.length) ok = false;
    const result: EvalCaseResult = {
      id: c.id,
      question: c.question,
      expect: c.expect,
      got,
      ok,
      invented,
      topScore,
      reply,
      note:
        decision.kind === 'handoff'
          ? decision.details
          : decision.kind === 'failure'
            ? decision.details
            : '',
    };
    results.push(result);
    deps.onCase?.(result);
  }
  const accuracy = results.filter((r) => r.ok).length / Math.max(1, results.length);
  const inventedCount = results.filter((r) => r.invented.length).length;
  return {
    results,
    accuracy,
    inventedCount,
    lowConfidenceSent,
    costUsd: Math.round(cost * 10_000) / 10_000,
    passed: accuracy >= 0.7 && inventedCount === 0 && lowConfidenceSent === 0,
  };
}
