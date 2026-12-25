import '../load-env';
import { AiProviders } from '../ai/ai-providers.module';
import { parseEnv } from '../config/env';
import { loadDataset, runEval } from '../eval/run-eval';

/**
 * AI quality check on the eval set (apps/api/eval/dataset.json, ru + tg questions about an invented
 * furniture shop). Uses the providers from apps/api/.env; with AI_PROVIDER=anthropic and
 * EMBEDDINGS_PROVIDER=voyage it calls the real APIs (costs a few cents per run; the total is printed).
 *   pnpm --filter @javob/api ai:eval
 * Run after every prompt change. Passes at >= 70% correct, no invented numbers and no unsure
 * answer sent. Exit code 1 otherwise.
 */
const print = (line: string) => process.stdout.write(`${line}\n`);

async function main(): Promise<void> {
  const env = parseEnv();
  const ai = new AiProviders(env);
  if (!ai.llm || !ai.embeddings) {
    throw new Error(
      'Set AI_PROVIDER and EMBEDDINGS_PROVIDER (anthropic/voyage, or fake) in apps/api/.env',
    );
  }
  const dataset = loadDataset();
  print(
    `Eval: ${dataset.cases.length} cases, LLM ${ai.llm.provider} (${env.AI_MODEL}), ` +
      `embeddings ${ai.embeddings.provider} (${ai.embeddings.model}), min score ${ai.minScore}\n`,
  );
  const report = await runEval(dataset, {
    llm: ai.llm,
    embeddings: ai.embeddings,
    model: env.AI_MODEL,
    minScore: ai.minScore,
    onCase: (r) =>
      print(
        `${r.ok ? 'ok  ' : 'FAIL'} ${r.id} [${r.expect} -> ${r.got}] score=${r.topScore ?? '-'} ${r.question}` +
          (r.reply ? `\n       > ${r.reply}` : r.note ? `\n       ~ ${r.note}` : '') +
          (r.invented.length ? `\n       !! invented numbers: ${r.invented.join(', ')}` : ''),
      ),
  });
  const byKind = (k: string) => {
    const rs = report.results.filter((r) => r.expect === k);
    return `${rs.filter((r) => r.ok).length}/${rs.length}`;
  };
  print(
    `\nCorrect: ${(report.accuracy * 100).toFixed(1)}% (templates ${byKind('template')}, ` +
      `handoffs ${byKind('handoff')}, answers ${byKind('answer')})`,
  );
  print(
    `Invented numbers: ${report.inventedCount}; unsure answers sent: ${report.lowConfidenceSent}`,
  );
  print(`Estimated LLM cost of this run: $${report.costUsd}`);
  print(report.passed ? 'PASSED' : 'NOT PASSED (need >= 70%, 0 invented, 0 unsure sent)');
  process.exitCode = report.passed ? 0 : 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
