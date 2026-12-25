import '../load-env';
import { randomBytes } from 'node:crypto';
import { hashSecret, TELEGRAM_SECRET_HEADER } from '../channels/adapters/telegram/telegram.adapter';
import { uuidv7 } from '../common/uuid7';
import { parseEnv } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Load test (stages doc, week 5): sends signed Telegram webhooks to a running API at a fixed rate
 * and checks that every message ends up in the inbox exactly once. Creates a throwaway company with
 * one bot channel (AI off, operators answer), deletes it at the end unless --keep.
 *
 *   pnpm --filter @javob/api build
 *   node dist/main.js & node dist/worker.js &
 *   node dist/scripts/load-test.js --rate 50 --seconds 600 --chats 500 --url http://localhost:4000
 *
 * Never point it at a server with real customers: it writes test rows into the database it can reach.
 */
interface Options {
  url: string;
  rate: number;
  seconds: number;
  chats: number;
  keep: boolean;
  drainSec: number;
}

function parseArgs(argv: string[]): Options {
  const get = (name: string, fallback: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 && argv[i + 1] ? argv[i + 1]! : fallback;
  };
  return {
    url: get('url', 'http://localhost:4000').replace(/\/+$/, ''),
    rate: Number(get('rate', '50')),
    seconds: Number(get('seconds', '60')),
    chats: Number(get('chats', '500')),
    keep: argv.includes('--keep'),
    drainSec: Number(get('drain', '180')),
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!;
}

async function main(): Promise<void> {
  const o = parseArgs(process.argv.slice(2));
  const env = parseEnv();
  if (env.NODE_ENV === 'production') throw new Error('Refusing to run against NODE_ENV=production');
  const prisma = new PrismaService(env);
  const tenantId = uuidv7();
  const channelId = uuidv7();
  const secret = randomBytes(24).toString('base64url');
  await prisma.withTenant(tenantId, async (tx) => {
    await tx.tenant.create({
      data: {
        id: tenantId,
        name: 'Load test',
        slug: `load-${Date.now().toString(36)}`,
        plan: 'pro',
      },
    });
    await tx.aiSettings.create({ data: { tenantId, defaultMode: 'human' } });
    await tx.channel.create({
      data: {
        id: channelId,
        tenantId,
        type: 'telegram',
        mode: 'bot',
        externalId: `load-${channelId}`,
        name: 'Load test bot',
        webhookSecretHash: hashSecret(secret),
      },
    });
  });
  const total = Math.round(o.rate * o.seconds);
  process.stdout.write(
    `Sending ${total} messages: ${o.rate}/s for ${o.seconds}s across ${o.chats} chats to ${o.url}\n`,
  );

  const latencies: number[] = [];
  const statuses = new Map<string, number>();
  const inFlight = new Set<Promise<void>>();
  const started = Date.now();
  const baseChat = 7_000_000_000 + Math.floor(Math.random() * 1_000_000);
  for (let i = 0; i < total; i++) {
    const due = started + (i * 1000) / o.rate;
    const wait = due - Date.now();
    if (wait > 0) await sleep(wait);
    const chatId = baseChat + (i % o.chats);
    const messageId = i + 1;
    const body = JSON.stringify({
      update_id: messageId,
      message: {
        message_id: messageId,
        from: { id: chatId, is_bot: false, first_name: `Клиент ${i % o.chats}` },
        chat: { id: chatId, first_name: `Клиент ${i % o.chats}`, type: 'private' },
        date: Math.floor(Date.now() / 1000),
        text: `Нагрузочный тест ${messageId}: сколько стоит доставка?`,
      },
    });
    const t0 = performance.now();
    const p = fetch(`${o.url}/webhooks/telegram/${channelId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [TELEGRAM_SECRET_HEADER]: secret },
      body,
      signal: AbortSignal.timeout(10_000),
    })
      .then(async (res) => {
        await res.arrayBuffer();
        statuses.set(String(res.status), (statuses.get(String(res.status)) ?? 0) + 1);
      })
      .catch((error: unknown) => {
        const key = error instanceof Error ? error.name : 'error';
        statuses.set(key, (statuses.get(key) ?? 0) + 1);
      })
      .finally(() => {
        latencies.push(performance.now() - t0);
        inFlight.delete(p);
      });
    inFlight.add(p);
    if ((i + 1) % (o.rate * 30) === 0) {
      process.stdout.write(`  ${i + 1}/${total} sent, ${inFlight.size} in flight\n`);
    }
  }
  await Promise.all(inFlight);
  const sendSec = (Date.now() - started) / 1000;
  const accepted = statuses.get('200') ?? 0;

  // Wait for the worker to store everything.
  const drainStart = Date.now();
  let stored = 0;
  while (Date.now() - drainStart < o.drainSec * 1000) {
    stored = await prisma.withTenant(tenantId, (tx) =>
      tx.message.count({ where: { tenantId, channelId } }),
    );
    if (stored >= accepted) break;
    await sleep(1000);
  }
  const drainSec = (Date.now() - drainStart) / 1000;
  const stats = await prisma.withTenant(tenantId, async (tx) => {
    const [dup] = await tx.$queryRaw<{ duplicates: bigint }[]>`
      SELECT count(*) - count(DISTINCT external_message_id) AS duplicates
      FROM messages WHERE tenant_id = ${tenantId}::uuid AND channel_id = ${channelId}::uuid`;
    const [lag] = await tx.$queryRaw<
      { p50: number | null; p95: number | null; max: number | null; unprocessed: bigint }[]
    >`
      SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM processed_at - received_at))::float8 AS p50,
             percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM processed_at - received_at))::float8 AS p95,
             max(extract(epoch FROM processed_at - received_at))::float8 AS max,
             count(*) FILTER (WHERE processed_at IS NULL) AS unprocessed
      FROM webhook_events WHERE tenant_id = ${tenantId}::uuid AND channel_id = ${channelId}::uuid`;
    const conversations = await tx.conversation.count({ where: { tenantId, channelId } });
    return { duplicates: Number(dup?.duplicates ?? 0), lag, conversations };
  });
  latencies.sort((a, b) => a - b);
  const fmt = (n: number | null | undefined) =>
    n === null || n === undefined ? '-' : n.toFixed(2);
  const report = {
    sent: total,
    sendSeconds: Number(sendSec.toFixed(1)),
    achievedRatePerSec: Number((total / sendSec).toFixed(1)),
    responses: Object.fromEntries(statuses),
    webhookLatencyMs: {
      p50: Number(percentile(latencies, 50).toFixed(1)),
      p95: Number(percentile(latencies, 95).toFixed(1)),
      p99: Number(percentile(latencies, 99).toFixed(1)),
      max: Number((latencies.at(-1) ?? 0).toFixed(1)),
    },
    storedMessages: stored,
    lost: accepted - stored,
    duplicates: stats.duplicates,
    conversations: stats.conversations,
    ingestLagSec: { p50: fmt(stats.lag?.p50), p95: fmt(stats.lag?.p95), max: fmt(stats.lag?.max) },
    unprocessedEvents: Number(stats.lag?.unprocessed ?? 0),
    drainSecondsAfterLastSend: Number(drainSec.toFixed(1)),
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  const ok = accepted === total && report.lost === 0 && report.duplicates === 0;
  process.stdout.write(ok ? 'PASS: no message lost or duplicated\n' : 'FAIL\n');

  if (!o.keep)
    await prisma.withTenant(tenantId, (tx) => tx.tenant.deleteMany({ where: { id: tenantId } }));
  await prisma.$disconnect();
  process.exit(ok ? 0 : 1);
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
