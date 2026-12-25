import '../load-env';
import { writeFile } from 'node:fs/promises';
import { parseEnv } from '../config/env';
import { buildPilotReport, renderPilotReport } from '../pilot/report';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Daily pilot review for one or more companies: MVP numbers and the conversations to read
 * (handoffs, AI failures, low-confidence answers). Markdown to stdout or --out <file>.
 *
 *   node dist/scripts/pilot-report.js --tenant <company id> [--tenant <id> ...]
 *     [--days 1] [--low-confidence 0.75] [--no-text] [--out report.md]
 *
 * The report holds customers' messages: keep it on the server or delete it after the review,
 * unless --no-text.
 */
async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const tenants: string[] = [];
  let days = 1;
  let lowConfidence = 0.75;
  let out: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--tenant') tenants.push(argv[++i] ?? '');
    else if (a === '--days') days = Number(argv[++i]);
    else if (a === '--low-confidence') lowConfidence = Number(argv[++i]);
    else if (a === '--out') out = argv[++i];
  }
  if (tenants.length === 0 || tenants.some((t) => !t)) {
    throw new Error(
      'Usage: pilot-report --tenant <company id> [--days 1] [--no-text] [--out file]',
    );
  }
  if (!Number.isInteger(days) || days < 1 || days > 90) throw new Error('--days: 1..90');
  const includeText = !argv.includes('--no-text');

  const prisma = new PrismaService(parseEnv());
  try {
    const parts: string[] = [];
    for (const tenantId of tenants) {
      const report = await buildPilotReport(prisma, tenantId, { days, lowConfidence, includeText });
      parts.push(renderPilotReport(report));
    }
    const md = parts.join('\n---\n\n');
    if (out) {
      await writeFile(out, md, { mode: 0o600 });
      process.stdout.write(`Written to ${out}\n`);
    } else {
      process.stdout.write(md);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
