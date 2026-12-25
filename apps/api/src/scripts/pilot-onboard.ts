import '../load-env';
import { parseEnv } from '../config/env';
import { fetchClient, loadPilotSpec, OnboardingError, runOnboarding } from '../pilot/onboarding';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Creates a pilot company from a JSON file (docs/pilot/company.example.json) through the running
 * API, then sets its plan. Prints the generated passwords once: hand them over in person and ask
 * everyone to change theirs. Safe to run again: only what is missing is added.
 *
 *   pnpm --filter @javob/api build
 *   node dist/scripts/pilot-onboard.js --file pilot/dilshod-shop.json --url https://api.example.tj
 *   # company already exists (add templates, documents, operators):
 *   OWNER_PASSWORD=... node dist/scripts/pilot-onboard.js --file ... --existing
 *
 * Needs DATABASE_URL (as the app) only for the plan; everything else goes through the API.
 */
function arg(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const file = arg(argv, 'file');
  if (!file)
    throw new Error('Usage: pilot-onboard --file <company.json> [--url <api>] [--existing]');
  const url = arg(argv, 'url') ?? process.env.PUBLIC_API_URL ?? 'http://localhost:4000';
  const existing = argv.includes('--existing');
  const ownerPassword = process.env.OWNER_PASSWORD;
  if (existing && !ownerPassword)
    throw new Error('--existing needs OWNER_PASSWORD in the environment');

  const { spec, baseDir } = await loadPilotSpec(file);
  const log = (line: string) => process.stdout.write(`${line}\n`);
  log(`Onboarding "${spec.company.name}" (${spec.company.slug}) via ${url}`);
  const result = await runOnboarding(spec, fetchClient(url), {
    existingOwnerPassword: existing ? ownerPassword : undefined,
    baseDir,
    log,
  });

  const env = parseEnv();
  const prisma = new PrismaService(env);
  try {
    await prisma.withTenant(result.tenantId, (tx) =>
      tx.tenant.update({ where: { id: result.tenantId }, data: { plan: result.plan } }),
    );
    log(`Plan set to "${result.plan}"`);
  } finally {
    await prisma.$disconnect();
  }

  log('');
  log(`Company id (for pilot-report --tenant): ${result.tenantId}`);
  if (result.credentials.length > 0) {
    log('');
    log(
      'Passwords generated now (shown once; hand over in person, ask to change after first login):',
    );
    for (const c of result.credentials) log(`  ${c.role.padEnd(8)} ${c.email}  ${c.password}`);
  }
  log('');
  log(
    'Next: connect the channels in the app (Каналы), check Knowledge shows every document as ready.',
  );
}

main().catch((error: unknown) => {
  if (error instanceof OnboardingError) {
    process.stderr.write(`${error.message}\n`);
    if (error.step === 'register' && error.status === 409) {
      process.stderr.write(
        'The company or email exists. To add what is missing: OWNER_PASSWORD=... --existing\n',
      );
    }
  } else {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  }
  process.exit(1);
});
