import { Injectable, Logger } from '@nestjs/common';
import { QueueService } from '../queues/queues.module';
import { WebhookEventsRepository } from '../webhooks/webhook-events.repository';

/** Stored events not processed after this long are put back into the ingest queue. */
export const SWEEP_OLDER_THAN_SEC = 120;
export const SWEEP_MAX_ATTEMPTS = 5;
export const WEBHOOK_RETENTION_DAYS = 30;

/** Scheduled housekeeping (maintenance queue, every minute). */
@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name);

  constructor(
    private readonly events: WebhookEventsRepository,
    private readonly queues: QueueService,
  ) {}

  /** Re-enqueues events that were stored while Redis was down or whose job was lost. */
  async sweepWebhookEvents(): Promise<number> {
    const ids = await this.events.pending(SWEEP_OLDER_THAN_SEC, SWEEP_MAX_ATTEMPTS, 500);
    for (const id of ids) await this.queues.enqueueIngest(id);
    if (ids.length) this.logger.log(`Re-enqueued ${ids.length} webhook event(s)`);
    return ids.length;
  }

  async purgeWebhookEvents(): Promise<number> {
    return this.events.purge(WEBHOOK_RETENTION_DAYS);
  }
}
