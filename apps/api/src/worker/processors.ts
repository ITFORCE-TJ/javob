import { type INestApplicationContext, Logger } from '@nestjs/common';
import { QUEUES } from '@javob/shared';
import { DelayedError, type Job, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { ENV } from '../config/config.module';
import { type Env } from '../config/env';
import { AiReplyService, AiRetryError } from '../ai/ai-reply.service';
import { IngestService } from '../ingest/ingest.service';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { OutboundService } from '../outbound/outbound.service';
import {
  type AiReplyJob,
  type IngestJob,
  type KbIndexJob,
  type OutboundJob,
  QueueService,
} from '../queues/queues.module';
import { captureError } from '../ops/sentry';
import { MaintenanceService } from './maintenance.service';

export interface RunningWorkers {
  close(): Promise<void>;
}

const SWEEP_EVERY_MS = 60_000;

/**
 * Starts the BullMQ consumers in a Nest context that has WorkerModule's providers (the worker
 * process, or an e2e test). Jobs live in Redis, so a restart picks up where it stopped; close()
 * lets running jobs finish first.
 */
export async function startWorkers(
  app: INestApplicationContext,
  options: { maintenance?: boolean } = {},
): Promise<RunningWorkers> {
  const env = app.get<Env>(ENV);
  const logger = new Logger('Worker');
  const ingest = app.get(IngestService);
  const outbound = app.get(OutboundService);
  const aiReply = app.get(AiReplyService);
  const knowledge = app.get(KnowledgeService);
  const connections: Redis[] = [];
  const connection = () => {
    const c = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
    connections.push(c);
    return c;
  };

  const workers: Worker[] = [
    new Worker<IngestJob>(
      QUEUES.ingest,
      async (job) => {
        await ingest.process(job.data.eventId);
      },
      { connection: connection(), concurrency: 20 },
    ),
    new Worker<OutboundJob>(
      QUEUES.outbound,
      async (job: Job<OutboundJob>, token?: string) => {
        const { tenantId, messageId, retryLater = 0 } = job.data;
        try {
          const result = await outbound.process(tenantId, messageId, retryLater);
          if (result.kind === 'wait') {
            // The channel (429 retry_after) or our limiter asked to wait: same job, later.
            await job.updateData({ ...job.data, retryLater: retryLater + 1 });
            await job.moveToDelayed(Date.now() + result.ms, token);
            throw new DelayedError();
          }
        } catch (error) {
          if (error instanceof DelayedError) throw error;
          const lastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
          if (lastAttempt)
            await outbound.failAfterRetries(tenantId, messageId).catch(() => undefined);
          throw error;
        }
      },
      { connection: connection(), concurrency: 10 },
    ),
    new Worker<AiReplyJob>(
      QUEUES.aiReply,
      async (job: Job<AiReplyJob>) => {
        const { tenantId, conversationId } = job.data;
        try {
          await aiReply.process(tenantId, conversationId);
        } catch (error) {
          const lastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
          if (lastAttempt) {
            // Never leave the customer without an answer: a person takes over.
            const message = error instanceof Error ? error.message : String(error);
            await aiReply
              .handOffAfterError(tenantId, conversationId, message)
              .catch((e: unknown) =>
                logger.error(`AI handoff failed for ${conversationId}: ${String(e)}`),
              );
            if (error instanceof AiRetryError) return;
          }
          throw error;
        }
      },
      { connection: connection(), concurrency: 10 },
    ),
    new Worker<KbIndexJob>(
      QUEUES.kbIndex,
      async (job: Job<KbIndexJob>) => {
        const { tenantId, documentId } = job.data;
        try {
          await knowledge.index(tenantId, documentId);
        } catch (error) {
          const lastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
          if (lastAttempt) {
            await knowledge.markFailed(
              tenantId,
              documentId,
              'Не удалось обработать документ. Попробуйте «Обновить» позже.',
            );
          }
          throw error;
        }
      },
      { connection: connection(), concurrency: 2 },
    ),
  ];

  if (options.maintenance !== false) {
    const maintenance = app.get(MaintenanceService);
    const queues = app.get(QueueService);
    await queues.maintenance.upsertJobScheduler('sweep-webhook-events', { every: SWEEP_EVERY_MS });
    await queues.maintenance.upsertJobScheduler(
      'purge-webhook-events',
      { pattern: '30 3 * * *' },
      { name: 'purge-webhook-events' },
    );
    await queues.maintenance.upsertJobScheduler(
      'refresh-instagram-tokens',
      { pattern: '0 4 * * *' },
      { name: 'refresh-instagram-tokens' },
    );
    workers.push(
      new Worker(
        QUEUES.maintenance,
        async (job) => {
          if (job.name === 'purge-webhook-events') await maintenance.purgeWebhookEvents();
          else if (job.name === 'refresh-instagram-tokens')
            await maintenance.refreshInstagramTokens();
          else {
            // Every minute; one failing step must not stop the others.
            for (const step of [
              () => maintenance.sweepWebhookEvents(),
              () => maintenance.assignWaiting(),
              () => maintenance.checkAlerts(),
            ]) {
              await step().catch((error: unknown) => {
                logger.error(`Maintenance step failed: ${String(error)}`);
                captureError(error, { process: 'worker', queue: 'maintenance' });
              });
            }
          }
        },
        { connection: connection(), concurrency: 1 },
      ),
    );
  }

  for (const worker of workers) {
    worker.on('failed', (job, error) => {
      logger.warn(`${worker.name} job ${job?.id ?? '?'} failed: ${error.message}`);
      // Report only the last attempt: earlier ones are retried and usually succeed.
      if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
        captureError(error, { process: 'worker', queue: worker.name });
      }
    });
    worker.on('error', (error) => logger.error(`${worker.name}: ${error.message}`));
  }
  await Promise.all(workers.map((w) => w.waitUntilReady()));

  return {
    async close() {
      await Promise.all(workers.map((w) => w.close()));
      await Promise.all(connections.map((c) => c.quit().catch(() => c.disconnect())));
    },
  };
}
