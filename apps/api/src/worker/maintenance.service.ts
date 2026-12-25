import { Injectable, Logger } from '@nestjs/common';
import { MetaChannelsService } from '../channels/meta-channels.service';
import { OpsService } from '../ops/ops.service';
import { AssignmentService } from '../team/assignment.service';
import { QueueService } from '../queues/queues.module';
import { WebhookEventsRepository } from '../webhooks/webhook-events.repository';

/** Stored events not processed after this long are put back into the ingest queue. */
export const SWEEP_OLDER_THAN_SEC = 120;
export const SWEEP_MAX_ATTEMPTS = 5;
export const WEBHOOK_RETENTION_DAYS = 30;
/** Instagram tokens with less than this left are refreshed (they live 60 days). */
export const INSTAGRAM_REFRESH_BEFORE_DAYS = 10;
const DAY_MS = 86_400_000;

/** Scheduled housekeeping (maintenance queue, every minute). */
@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name);

  constructor(
    private readonly events: WebhookEventsRepository,
    private readonly queues: QueueService,
    private readonly meta: MetaChannelsService,
    private readonly assignment: AssignmentService,
    private readonly ops: OpsService,
  ) {}

  /** Round robin for conversations still in the queue (e.g. nobody was online at handoff). */
  assignWaiting(): Promise<number> {
    return this.assignment.sweep();
  }

  /** Queue depth, failed sends, channels in error: logs, Sentry and the ops Telegram chat. */
  async checkAlerts(): Promise<number> {
    return (await this.ops.checkAlerts()).length;
  }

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

  /** Daily: refresh long-lived Instagram tokens before they expire (only tokens older than 24 hours can be refreshed). */
  async refreshInstagramTokens(now = new Date()): Promise<number> {
    const due = await this.events.instagramChannelsExpiring(
      new Date(now.getTime() + INSTAGRAM_REFRESH_BEFORE_DAYS * DAY_MS),
      new Date(now.getTime() - DAY_MS),
      500,
    );
    let refreshed = 0;
    for (const channel of due) {
      if (await this.meta.refreshInstagramToken(channel.tenantId, channel.id)) refreshed++;
    }
    if (due.length) this.logger.log(`Refreshed ${refreshed} of ${due.length} Instagram token(s)`);
    return refreshed;
  }
}
