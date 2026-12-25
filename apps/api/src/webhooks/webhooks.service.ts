import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { apiError, notFound } from '../common/errors';
import { isUuid } from '../common/uuid7';
import { ENV } from '../config/config.module';
import { type Env } from '../config/env';
import { TelegramAdapter, hashSecret } from '../channels/adapters/telegram/telegram.adapter';
import { type WebhookRequest } from '../channels/channel-adapter';
import { QueueService } from '../queues/queues.module';
import { WebhookEventsRepository } from './webhook-events.repository';

/** Path segment of the shared bot's webhook: /webhooks/telegram/javob. */
export const SHARED_TELEGRAM_PATH = 'javob';

/**
 * Webhook receivers: verify, store the raw payload in webhook_events, enqueue `ingest`, answer.
 * Nothing slow happens here (no channel API calls, no AI); the worker does the rest.
 */
@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);
  private readonly sharedSecretHash: string | null;

  constructor(
    private readonly events: WebhookEventsRepository,
    private readonly queues: QueueService,
    private readonly telegram: TelegramAdapter,
    @Inject(ENV) env: Pick<Env, 'TELEGRAM_SHARED_WEBHOOK_SECRET'>,
  ) {
    this.sharedSecretHash = env.TELEGRAM_SHARED_WEBHOOK_SECRET
      ? hashSecret(env.TELEGRAM_SHARED_WEBHOOK_SECRET)
      : null;
  }

  async receiveTelegram(target: string, req: WebhookRequest, payload: unknown): Promise<void> {
    let channelId: string | null = null;
    if (target === SHARED_TELEGRAM_PATH) {
      if (!this.sharedSecretHash) throw notFound();
      this.assertSecret(req, this.sharedSecretHash);
    } else {
      if (!isUuid(target)) throw notFound();
      const channel = await this.events.channelById(target);
      if (!channel || channel.type !== 'telegram' || channel.mode !== 'bot') throw notFound();
      this.assertSecret(req, channel.webhookSecretHash);
      // A disconnected bot: Telegram may still deliver until deleteWebhook lands. Accept and drop.
      if (channel.status === 'disconnected') return;
      channelId = channel.id;
    }

    const eventId = await this.events.insert('telegram', channelId, payload);
    try {
      await this.queues.enqueueIngest(eventId);
    } catch (error) {
      // The event is stored; the maintenance sweep enqueues it when Redis is back.
      this.logger.error(
        `Could not enqueue webhook event ${eventId}: ${error instanceof Error ? error.message : error}`,
      );
    }
  }

  private assertSecret(req: WebhookRequest, expectedHash: string | null): void {
    if (!this.telegram.verifyWebhook(req, expectedHash)) {
      throw apiError(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Invalid webhook secret');
    }
  }
}
