import { describe, expect, it } from 'vitest';
import { FakeEmbeddingsClient } from '../ai/providers/fake-embeddings.client';
import { FakeLlmClient } from '../ai/providers/fake-llm.client';
import { loadDataset, runEval } from './run-eval';

describe('eval set', () => {
  const dataset = loadDataset();

  it('has 50-100 cases in Russian and Tajik', () => {
    expect(dataset.cases.length).toBeGreaterThanOrEqual(50);
    expect(dataset.cases.length).toBeLessThanOrEqual(100);
    expect(dataset.cases.filter((c) => c.language === 'tg').length).toBeGreaterThanOrEqual(10);
    expect(new Set(dataset.cases.map((c) => c.id)).size).toBe(dataset.cases.length);
  });

  // The fake model knows nothing, so only the parts that do not depend on the LLM are checked:
  // template matching, handoff keywords, and that nothing invented ever goes out.
  it('routes every template and keyword-handoff case correctly without an LLM', async () => {
    const embeddings = new FakeEmbeddingsClient();
    const report = await runEval(dataset, {
      llm: new FakeLlmClient(),
      embeddings,
      model: 'fake',
      minScore: embeddings.defaultMinScore,
    });
    const templateCases = report.results.filter((r) => r.expect === 'template');
    expect(templateCases.filter((r) => !r.ok).map((r) => `${r.id}: ${r.got}`)).toEqual([]);
    const keywordCases = report.results.filter((r) => r.got === 'handoff:keyword');
    expect(keywordCases.length).toBeGreaterThanOrEqual(10);
    expect(keywordCases.every((r) => r.expect === 'handoff')).toBe(true);
    expect(report.inventedCount).toBe(0);
    expect(report.lowConfidenceSent).toBe(0);
  });
});
