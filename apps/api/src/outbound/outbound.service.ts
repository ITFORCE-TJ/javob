import { Inject, Injectable, Logger } from '@nestjs/common';
import { type DeliveryStatus, type OutboundMessage, WS_EVENTS } from '@javob/shared';
import { type Redis } from 'ioredis';
import { ChannelCredentials } from '../channels/channel-credentials';
import {
  CHANNEL_ADAPTERS,
  type ChannelAdapters,
  ChannelSendError,
  RetryLaterError,
} from '../channels/channel-adapter';
import { replyWindow } from '../channels/reply-window';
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
  private readonly limiter: SendRateLimiter;

  constructor(
    private readonly prisma: PrismaService,
    private readonly credentials: ChannelCredentials,
    private readonly realtime: RealtimePublisher,
    @Inject(CHANNEL_ADAPTERS) private readonly adapters: ChannelAdapters,
    @Inject(REDIS) redis: Redis,
  ) {
    this.limiter = new SendRateLimiter(redis);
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
    if (!replyWindow(channel, conversation.lastCustomerMsgAt).canReply) {
      return this.fail(tenantId, messageId, 'WINDOW_CLOSED');
    }

    const botKey = channel.mode === 'business' ? 'shared' : channel.id;
    const wait = await this.limiter.reserve(botKey, conversation.externalChatId);
    if (wait > 0) return this.postpone(tenantId, messageId, wait, retryLater);

    const out: OutboundMessage = {
      externalChatId: conversation.externalChatId,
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
          await this.markChannelError(tenantId, channel.id, 'Токен бота недействителен');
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
    const message = await this.prisma.withTenant(tenantId, (tx) =>
      tx.message.update({ where: { id: messageId }, data: data as Prisma.MessageUpdateInput }),
    );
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
