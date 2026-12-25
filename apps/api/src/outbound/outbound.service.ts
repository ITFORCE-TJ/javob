import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type ChannelType,
  type DeliveryStatus,
  type OutboundMessage,
  WS_EVENTS,
} from '@javob/shared';
import { type Redis } from 'ioredis';
import { ChannelCredentials } from '../channels/channel-credentials';
import {
  CHANNEL_ADAPTERS,
  type ChannelAdapters,
  ChannelSendError,
  RetryLaterError,
} from '../channels/channel-adapter';
import { replyWindow } from '../channels/reply-window';
import { isUniqueViolation } from '../common/errors';
import { toMessageItem } from '../conversations/conversation.mapper';
import { type Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimePublisher } from '../realtime/realtime.publisher';
import { REDIS } from '../redis/redis.module';
import { SendRateLimiter } from './send-rate-limiter';

/** How many times a 429 / rate-limit wait may postpone one message before it fails. */
export const MAX_RETRY_LATER = 10;

export type OutboundResult =
  | { kind: 'sent'; externalMessageId: string }
  | { kind: 'skipped' }
  | { kind: 'failed'; code: string }
  | { kind: 'wait'; ms: number };

/**
 * Outbound worker step for one stored message: checks the channel and the reply window, applies
 * the send rate limits, calls the adapter, records the result. Throws for errors worth a retry
 * with backoff (network, 5xx); returns `wait` when the channel or our limiter asks to wait.
 */
@Injectable()
export class OutboundService {
  private readonly logger = new Logger(OutboundService.name);
  private readonly limiters: Record<ChannelType, SendRateLimiter>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly credentials: ChannelCredentials,
    private readonly realtime: RealtimePublisher,
    @Inject(CHANNEL_ADAPTERS) private readonly adapters: ChannelAdapters,
    @Inject(REDIS) redis: Redis,
  ) {
    // Per chat 1 message per second everywhere; per sender: Telegram ~25/s per bot, WhatsApp up
    // to 80/s per number, Messenger/Instagram 40/s per page or account (Meta may stop delivering
    // to the inbox of a page that sends more).
    this.limiters = {
      telegram: new SendRateLimiter(redis, 1_000, 25),
      whatsapp: new SendRateLimiter(redis, 1_000, 80),
      instagram: new SendRateLimiter(redis, 1_000, 40),
      messenger: new SendRateLimiter(redis, 1_000, 40),
    };
  }

  async process(tenantId: string, messageId: string, retryLater = 0): Promise<OutboundResult> {
    const loaded = await this.prisma.withTenant(tenantId, (tx) =>
      tx.message.findFirst({
        where: { id: messageId, tenantId },
        include: {
          conversation: { select: { externalChatId: true, lastCustomerMsgAt: true } },
          channel: true,
        },
      }),
    );
    if (!loaded || loaded.direction !== 'out' || loaded.isDraft) return { kind: 'skipped' };
    if (loaded.deliveryStatus !== 'pending' || loaded.externalMessageId) return { kind: 'skipped' };

    const { channel, conversation } = loaded;
    const adapter = this.adapters.get(channel.type);
    if (!adapter) return this.fail(tenantId, messageId, 'CHANNEL_UNSUPPORTED');
    if (channel.status === 'disconnected')
      return this.fail(tenantId, messageId, 'CHANNEL_DISCONNECTED');
    const template = parseTemplate(loaded.template);
    if (template && channel.type !== 'whatsapp') {
      return this.fail(tenantId, messageId, 'CHANNEL_UNSUPPORTED');
    }
    // A WhatsApp template may be sent at any time; everything else needs an open window.
    const window = replyWindow(
      channel,
      conversation.lastCustomerMsgAt,
      new Date(),
      loaded.senderType === 'ai' ? 'ai' : 'operator',
    );
    if (!template && !window.canReply) {
      return this.fail(tenantId, messageId, 'WINDOW_CLOSED');
    }

    const botKey = channel.mode === 'business' ? 'shared' : channel.id;
    const wait = await this.limiters[channel.type].reserve(botKey, conversation.externalChatId);
    if (wait > 0) return this.postpone(tenantId, messageId, wait, retryLater);

    const out: OutboundMessage = template
      ? { externalChatId: conversation.externalChatId, template }
      : {
          externalChatId: conversation.externalChatId,
          ...(window.humanAgent ? { humanAgent: true } : {}),
          ...(loaded.text ? { text: loaded.text } : {}),
          ...(Array.isArray(loaded.attachments) && loaded.attachments.length
            ? { attachments: loaded.attachments as unknown as OutboundMessage['attachments'] }
            : {}),
        };
    try {
      const { externalMessageId } = await adapter.send(
        {
          id: channel.id,
          tenantId,
          type: channel.type,
          mode: channel.mode,
          externalId: channel.externalId,
          credentials: this.credentials.open(channel.id, channel.credentials),
        },
        out,
      );
      await this.record(tenantId, messageId, {
        deliveryStatus: 'sent',
        externalMessageId,
        errorCode: null,
      });
      return { kind: 'sent', externalMessageId };
    } catch (error) {
      if (error instanceof RetryLaterError) {
        return this.postpone(tenantId, messageId, error.retryAfterMs, retryLater);
      }
      if (error instanceof ChannelSendError) {
        if (error.code === 'TOKEN_INVALID') {
          await this.markChannelError(
            tenantId,
            channel.id,
            channel.type === 'telegram'
              ? 'Токен бота недействителен'
              : 'Доступ к каналу истёк или отозван. Подключите канал заново.',
          );
        }
        this.logger.warn(`Message ${messageId} rejected by ${channel.type}: ${error.code}`);
        return this.fail(tenantId, messageId, error.code);
      }
      throw error;
    }
  }

  /** Called by the worker when the last retry of a job failed with an unexpected error. */
  async failAfterRetries(tenantId: string, messageId: string): Promise<void> {
    await this.fail(tenantId, messageId, 'SEND_FAILED');
  }

  private async postpone(
    tenantId: string,
    messageId: string,
    ms: number,
    retryLater: number,
  ): Promise<OutboundResult> {
    if (retryLater >= MAX_RETRY_LATER) return this.fail(tenantId, messageId, 'RATE_LIMITED');
    return { kind: 'wait', ms };
  }

  private async fail(tenantId: string, messageId: string, code: string): Promise<OutboundResult> {
    await this.record(tenantId, messageId, { deliveryStatus: 'failed', errorCode: code });
    return { kind: 'failed', code };
  }

  private async record(
    tenantId: string,
    messageId: string,
    data: { deliveryStatus: DeliveryStatus; errorCode: string | null; externalMessageId?: string },
  ): Promise<void> {
    const update = (tx: Prisma.TransactionClient) =>
      tx.message.update({ where: { id: messageId }, data: data as Prisma.MessageUpdateInput });
    let message;
    try {
      message = await this.prisma.withTenant(tenantId, update);
    } catch (error) {
      // Meta may deliver the echo of this very message before the send call returns; the ingest
      // worker then stored it as a separate row with the same external id. Drop that copy.
      if (!data.externalMessageId || !isUniqueViolation(error)) throw error;
      message = await this.prisma.withTenant(tenantId, async (tx) => {
        const own = await tx.message.findFirstOrThrow({
          where: { id: messageId, tenantId },
          select: { channelId: true },
        });
        await tx.message.deleteMany({
          where: {
            tenantId,
            channelId: own.channelId,
            externalMessageId: data.externalMessageId,
            id: { not: messageId },
            direction: 'out',
            senderUserId: null,
          },
        });
        return update(tx);
      });
    }
    await this.realtime.publish(tenantId, WS_EVENTS.messageStatus, toMessageItem(message));
  }

  private async markChannelError(tenantId: string, channelId: string, lastError: string) {
    await this.prisma.withTenant(tenantId, (tx) =>
      tx.channel.update({ where: { id: channelId }, data: { status: 'error', lastError } }),
    );
    await this.realtime.publish(tenantId, WS_EVENTS.channelStatus, {
      id: channelId,
      status: 'error',
      lastError,
    });
  }
}

/** messages.template -> the adapter's template (WhatsApp). */
function parseTemplate(value: unknown): OutboundMessage['template'] | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const t = value as { name?: unknown; language?: unknown; params?: unknown };
  if (typeof t.name !== 'string' || typeof t.language !== 'string') return undefined;
  const params = Array.isArray(t.params)
    ? t.params.filter((p): p is string => typeof p === 'string')
    : [];
  return { name: t.name, language: t.language, params };
}
