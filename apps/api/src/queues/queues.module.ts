import { Global, Inject, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { QUEUES } from '@javob/shared';
import { type JobsOptions, Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { ENV } from '../config/config.module';
import { type Env } from '../config/env';

export interface IngestJob {
  eventId: string;
}

export interface OutboundJob {
  tenantId: string;
  messageId: string;
  /** How many times the channel asked us to wait (429); capped in the processor. */
  retryLater?: number;
}

export const INGEST_JOB_OPTIONS: JobsOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 2_000 },
  removeOnComplete: { age: 24 * 3600, count: 10_000 },
  removeOnFail: { age: 7 * 24 * 3600 },
};

export const OUTBOUND_JOB_OPTIONS: JobsOptions = {
  attempts: 6,
  backoff: { type: 'exponential', delay: 5_000 },
  removeOnComplete: { age: 24 * 3600, count: 10_000 },
  removeOnFail: { age: 7 * 24 * 3600 },
};

/**
 * Producers for the BullMQ queues (names in QUEUES). Job ids are the event or message id, so
 * enqueuing the same thing twice is a no-op while the first job is still known to Redis.
 */
@Injectable()
export class QueueService implements OnModuleDestroy {
  /** Separate connection: BullMQ requires maxRetriesPerRequest = null and owns its commands. */
  readonly connection: Redis;
  readonly ingest: Queue<IngestJob>;
  readonly outbound: Queue<OutboundJob>;
  readonly maintenance: Queue;

  constructor(@Inject(ENV) env: Pick<Env, 'REDIS_URL'>) {
    this.connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
    this.ingest = new Queue<IngestJob>(QUEUES.ingest, { connection: this.connection });
    this.outbound = new Queue<OutboundJob>(QUEUES.outbound, { connection: this.connection });
    this.maintenance = new Queue(QUEUES.maintenance, { connection: this.connection });
  }

  async enqueueIngest(eventId: string): Promise<void> {
    await this.ingest.add('event', { eventId }, { ...INGEST_JOB_OPTIONS, jobId: eventId });
  }

  async enqueueOutbound(tenantId: string, messageId: string): Promise<void> {
    await this.outbound.add(
      'message',
      { tenantId, messageId },
      { ...OUTBOUND_JOB_OPTIONS, jobId: messageId },
    );
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled([
      this.ingest.close(),
      this.outbound.close(),
      this.maintenance.close(),
    ]);
    await this.connection.quit().catch(() => this.connection.disconnect());
  }
}

@Global()
@Module({ providers: [QueueService], exports: [QueueService] })
export class QueuesModule {}
