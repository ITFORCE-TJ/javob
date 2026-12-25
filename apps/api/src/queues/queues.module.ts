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

export interface AiReplyJob {
  tenantId: string;
  conversationId: string;
}

export interface KbIndexJob {
  tenantId: string;
  documentId: string;
}

/** One retry after an error or an unusable answer; the processor then hands over. */
export const AI_REPLY_JOB_OPTIONS: JobsOptions = {
  attempts: 2,
  backoff: { type: 'fixed', delay: 2_000 },
  removeOnComplete: { age: 24 * 3600, count: 10_000 },
  removeOnFail: { age: 7 * 24 * 3600 },
};

export const KB_INDEX_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 10_000 },
  removeOnComplete: { age: 24 * 3600, count: 1_000 },
  removeOnFail: { age: 7 * 24 * 3600 },
};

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
  readonly aiReply: Queue<AiReplyJob>;
  readonly kbIndex: Queue<KbIndexJob>;

  constructor(@Inject(ENV) env: Pick<Env, 'REDIS_URL'>) {
    this.connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
    this.ingest = new Queue<IngestJob>(QUEUES.ingest, { connection: this.connection });
    this.outbound = new Queue<OutboundJob>(QUEUES.outbound, { connection: this.connection });
    this.maintenance = new Queue(QUEUES.maintenance, { connection: this.connection });
    this.aiReply = new Queue<AiReplyJob>(QUEUES.aiReply, { connection: this.connection });
    this.kbIndex = new Queue<KbIndexJob>(QUEUES.kbIndex, { connection: this.connection });
  }

  /**
   * AI answer for a conversation after `delayMs`. Debounced per conversation: another customer
   * message while the job waits moves it later (one answer to a burst); one that arrives while
   * the AI is working queues exactly one follow-up job.
   */
  async enqueueAiReply(tenantId: string, conversationId: string, delayMs: number): Promise<void> {
    await this.aiReply.add(
      'reply',
      { tenantId, conversationId },
      {
        ...AI_REPLY_JOB_OPTIONS,
        delay: delayMs,
        deduplication: { id: `ai:${conversationId}`, keepLastIfActive: true, reschedule: true },
      },
    );
  }

  /** (Re)index a knowledge document; one job per document at a time. */
  async enqueueKbIndex(tenantId: string, documentId: string): Promise<void> {
    await this.kbIndex.add(
      'index',
      { tenantId, documentId },
      {
        ...KB_INDEX_JOB_OPTIONS,
        deduplication: { id: `kb:${documentId}`, keepLastIfActive: true },
      },
    );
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
      this.aiReply.close(),
      this.kbIndex.close(),
    ]);
    await this.connection.quit().catch(() => this.connection.disconnect());
  }
}

@Global()
@Module({ providers: [QueueService], exports: [QueueService] })
export class QueuesModule {}
