import { timingSafeEqual } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { type ChannelType } from '@javob/shared';
import { apiError, notFound } from '../common/errors';
import { isUuid } from '../common/uuid7';
import { ENV } from '../config/config.module';
import { type Env } from '../config/env';
import { TelegramAdapter, hashSecret } from '../channels/adapters/telegram/telegram.adapter';
import {
  CHANNEL_ADAPTERS,
  type ChannelAdapters,
  type WebhookRequest,
} from '../channels/channel-adapter';
import { QueueService } from '../queues/queues.module';
import { WebhookEventsRepository } from './webhook-events.repository';

/** Path segment of the shared bot's webhook: /webhooks/telegram/javob. */
export const SHARED_TELEGRAM_PATH = 'javob';

/** /webhooks/meta/:product -> channel type. */
export const META_PRODUCTS: Readonly<Record<string, ChannelType>> = {
  whatsapp: 'whatsapp',
  instagram: 'instagram',
  messenger: 'messenger',
};

/**
 * Webhook receivers: verify, store the raw payload in webhook_events, enqueue `ingest`, answer.
 * Nothing slow happens here (no channel API calls, no AI); the worker does the rest.
 */
@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);
  private readonly sharedSecretHash: string | null;
  private readonly metaVerifyToken: string | undefined;

  constructor(
    private readonly events: WebhookEventsRepository,
    private readonly queues: QueueService,
    private readonly telegram: TelegramAdapter,
    @Inject(CHANNEL_ADAPTERS) private readonly adapters: ChannelAdapters,
    @Inject(ENV) env: Pick<Env, 'TELEGRAM_SHARED_WEBHOOK_SECRET' | 'META_VERIFY_TOKEN'>,
  ) {
    this.metaVerifyToken = env.META_VERIFY_TOKEN;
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

    await this.store('telegram', channelId, payload);
  }

  /** GET check when the webhook is saved in the Meta app (Webhooks -> Verify and save). */
  verifyMetaSubscription(
    product: string,
    query: Record<string, string | string[] | undefined>,
  ): string {
    if (!META_PRODUCTS[product] || !this.metaVerifyToken) throw notFound();
    const one = (key: string) => {
      const v = query[key];
      return Array.isArray(v) ? v[0] : v;
    };
    const token = one('hub.verify_token') ?? '';
    const challenge = one('hub.challenge');
    const expected = Buffer.from(this.metaVerifyToken);
    const given = Buffer.from(token);
    const matches = given.length === expected.length && timingSafeEqual(given, expected);
    if (one('hub.mode') !== 'subscribe' || !matches || !challenge) {
      throw apiError(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'Verification failed');
    }
    return challenge;
  }

  /**
   * One URL per Meta product for every company. The signature proves the payload comes from Meta;
   * the channel (phone_number_id, page id, Instagram account id) is resolved by the ingest worker,
   * so a batch for several channels is stored once.
   */
  async receiveMeta(product: string, req: WebhookRequest, payload: unknown): Promise<void> {
    const type = META_PRODUCTS[product];
    const adapter = type ? this.adapters.get(type) : undefined;
    if (!type || !adapter) throw notFound();
    if (!adapter.verifyWebhook(req, null)) {
      throw apiError(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Invalid webhook signature');
    }
    await this.store(type, null, payload);
  }

  private async store(
    source: ChannelType,
    channelId: string | null,
    payload: unknown,
  ): Promise<void> {
    const eventId = await this.events.insert(source, channelId, payload);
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
