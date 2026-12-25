import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type ChannelType,
  type ConversationMode,
  type DeliveryStatus,
  type NormalizedEvent,
  WS_EVENTS,
} from '@javob/shared';
import { type Redis } from 'ioredis';
import { AiProviders } from '../ai/ai-providers.module';
import { CHANNEL_ADAPTERS, type ChannelAdapters } from '../channels/channel-adapter';
import { TelegramApi } from '../channels/adapters/telegram/telegram-api';
import { isUniqueViolation } from '../common/errors';
import { uuidv7 } from '../common/uuid7';
import { ENV } from '../config/config.module';
import { type Env } from '../config/env';
import { loadConversation } from '../conversations/conversations.service';
import { toListItem, toMessageItem } from '../conversations/conversation.mapper';
import { type Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queues/queues.module';
import { RealtimePublisher } from '../realtime/realtime.publisher';
import { REDIS } from '../redis/redis.module';
import { AssignmentService } from '../team/assignment.service';
import {
  type WebhookChannel,
  WebhookEventsRepository,
} from '../webhooks/webhook-events.repository';
import {
  telegramOwnerKey,
  telegramLinkKey,
  TELEGRAM_OWNER_TTL_SEC,
} from './telegram-business-keys';

/**
 * Mode of a new conversation: the company's default from ai_settings (ai_draft unless changed),
 * or `human` when the server has no AI provider configured.
 */
export function initialConversationMode(
  aiAvailable: boolean,
  settings: { defaultMode: ConversationMode } | null,
): ConversationMode {
  if (!aiAvailable) return 'human';
  return settings?.defaultMode ?? 'ai_draft';
}

/** Order of delivery statuses: a receipt only moves a message forward. */
const STATUS_RANK: Record<DeliveryStatus, number> = {
  pending: 0,
  failed: 0,
  sent: 1,
  delivered: 2,
  read: 3,
};

export type IngestOutcome = 'processed' | 'already-processed' | 'missing';

/**
 * Ingest worker step: raw webhook event -> normalized events -> contact, conversation, message.
 * Idempotent: the unique index messages(channel_id, external_message_id) makes a repeated
 * delivery a no-op, and the whole message write is one transaction.
 */
@Injectable()
export class IngestService {
  private readonly logger = new Logger(IngestService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: WebhookEventsRepository,
    private readonly realtime: RealtimePublisher,
    private readonly telegramApi: TelegramApi,
    private readonly ai: AiProviders,
    private readonly queues: QueueService,
    @Inject(CHANNEL_ADAPTERS) private readonly adapters: ChannelAdapters,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Pick<Env, 'TELEGRAM_SHARED_BOT_TOKEN'>,
    private readonly assignment: AssignmentService,
  ) {}

  async process(eventId: string): Promise<IngestOutcome> {
    const event = await this.events.claim(eventId);
    if (!event) return 'missing';
    if (event.processedAt) return 'already-processed';

    const type: ChannelType = event.source;
    const adapter = this.adapters.get(type);
    let resolvedChannelId = event.channelId;
    try {
      if (!adapter) throw new Error(`No adapter for ${type}`);
      const sharedBot = type === 'telegram' && event.channelId === null;
      for (const normalized of adapter.normalize(event.payload, { sharedBot })) {
        const channelId = await this.handle(type, event.channelId, normalized);
        resolvedChannelId ??= channelId;
      }
      await this.events.finish(event.id, resolvedChannelId, null);
      return 'processed';
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.events.finish(event.id, resolvedChannelId, message).catch(() => undefined);
      throw error;
    }
  }

  /** Returns the channel the event belongs to, if one was found. */
  private async handle(
    type: ChannelType,
    channelIdFromUrl: string | null,
    ev: NormalizedEvent,
  ): Promise<string | null> {
    switch (ev.kind) {
      case 'link':
        await this.handleLink(ev);
        return null;
      case 'connection':
        return this.handleConnection(type, ev);
      case 'message':
      case 'echo': {
        const channel = channelIdFromUrl
          ? await this.events.channelById(channelIdFromUrl)
          : await this.events.channelByExternalId(type, ev.channelExternalId);
        if (!channel || channel.status === 'disconnected') return channel?.id ?? null;
        await this.storeMessage(channel, ev);
        return channel.id;
      }
      case 'status': {
        const channel = channelIdFromUrl
          ? await this.events.channelById(channelIdFromUrl)
          : await this.events.channelByExternalId(type, ev.channelExternalId);
        if (!channel) return null;
        await this.applyStatus(channel, ev);
        return channel.id;
      }
      case 'template':
        if (ev.template) {
          await this.events.setWaTemplateStatus(ev.template.metaTemplateId, ev.template.status);
        }
        return null;
      default:
        return null;
    }
  }

  /**
   * Delivery receipts for our outgoing messages. A status never goes back (read stays read); a
   * read receipt also marks earlier messages of the chat as read. Statuses of messages we do not
   * know (sent from another app, or arriving before the send was recorded) are ignored.
   */
  private async applyStatus(channel: WebhookChannel, ev: NormalizedEvent): Promise<void> {
    const status = ev.status;
    if (!status) return;
    const tenantId = channel.tenantId;
    const updated = await this.prisma.withTenant(tenantId, async (tx) => {
      let conversationId: string;
      let upTo: Date;
      if (ev.externalMessageId) {
        const target = await tx.message.findFirst({
          where: {
            tenantId,
            channelId: channel.id,
            externalMessageId: ev.externalMessageId,
            direction: 'out',
          },
          select: { id: true, conversationId: true, createdAt: true, deliveryStatus: true },
        });
        if (!target) return [];
        if (status === 'failed') {
          if (!['pending', 'sent'].includes(target.deliveryStatus)) return [];
          await tx.message.update({
            where: { id: target.id },
            data: { deliveryStatus: 'failed', errorCode: ev.errorCode ?? 'SEND_FAILED' },
          });
          return [target.id];
        }
        if (status !== 'read') {
          if (STATUS_RANK[status] <= STATUS_RANK[target.deliveryStatus]) return [];
          await tx.message.update({ where: { id: target.id }, data: { deliveryStatus: status } });
          return [target.id];
        }
        conversationId = target.conversationId;
        upTo = target.createdAt;
      } else {
        if (ev.watermark === undefined || status === 'failed') return [];
        const conversation = await tx.conversation.findFirst({
          where: { tenantId, channelId: channel.id, externalChatId: ev.externalChatId },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        });
        if (!conversation) return [];
        conversationId = conversation.id;
        upTo = new Date(ev.watermark);
      }
      const lower = (Object.keys(STATUS_RANK) as (keyof typeof STATUS_RANK)[]).filter(
        (s) => s !== 'pending' && s !== 'failed' && STATUS_RANK[s] < STATUS_RANK[status],
      );
      const rows = await tx.message.findMany({
        where: {
          tenantId,
          conversationId,
          direction: 'out',
          isDraft: false,
          createdAt: { lte: upTo },
          deliveryStatus: { in: lower },
          externalMessageId: { not: null },
        },
        select: { id: true },
        orderBy: { createdAt: 'desc' },
        take: 200,
      });
      if (rows.length === 0) return [];
      const ids = rows.map((r) => r.id);
      await tx.message.updateMany({ where: { id: { in: ids } }, data: { deliveryStatus: status } });
      return ids;
    });
    if (updated.length === 0) return;
    const rows = await this.prisma.withTenant(tenantId, (tx) =>
      tx.message.findMany({ where: { tenantId, id: { in: updated } } }),
    );
    for (const row of rows) {
      await this.realtime.publish(tenantId, WS_EVENTS.messageStatus, toMessageItem(row));
    }
  }

  private async storeMessage(channel: WebhookChannel, ev: NormalizedEvent): Promise<void> {
    if (!ev.externalMessageId) return;
    const tenantId = channel.tenantId;
    const at = new Date(ev.timestamp);
    const isCustomer = ev.kind === 'message';

    let result: Awaited<ReturnType<typeof this.writeMessage>>;
    try {
      result = await this.prisma.withTenant(tenantId, (tx) =>
        this.writeMessage(tx, channel, ev, at, isCustomer),
      );
    } catch (error) {
      // A parallel delivery of the same message (or the same new chat) won the race; the retry of
      // this job will find the rows. Duplicate message itself = success.
      if (isUniqueViolation(error)) {
        const exists = await this.prisma.withTenant(tenantId, (tx) =>
          tx.message.count({
            where: { tenantId, channelId: channel.id, externalMessageId: ev.externalMessageId },
          }),
        );
        if (exists) return;
      }
      throw error;
    }
    if (!result) return;
    await this.realtime.publish(tenantId, WS_EVENTS.messageCreated, toMessageItem(result.message));
    await this.realtime.publish(
      tenantId,
      WS_EVENTS.conversationUpdated,
      toListItem(result.conversation),
    );
    const c = result.conversation;
    if (
      isCustomer &&
      this.ai.available &&
      c.mode !== 'human' &&
      !c.assigneeId &&
      c.status !== 'closed'
    ) {
      // A failure here must not fail the ingest job (the message is stored); log and move on.
      await this.queues
        .enqueueAiReply(tenantId, c.id, result.replyDelaySec * 1000)
        .catch((error: unknown) =>
          this.logger.error(`Could not enqueue AI reply for ${c.id}: ${String(error)}`),
        );
    }
    // Waiting for an operator and nobody has it: round robin (if the company uses it).
    if (isCustomer && c.mode === 'human' && !c.assigneeId && c.status !== 'closed') {
      await this.assignment.tryAutoAssign(tenantId, c.id);
    }
  }

  private async writeMessage(
    tx: Prisma.TransactionClient,
    channel: WebhookChannel,
    ev: NormalizedEvent,
    at: Date,
    isCustomer: boolean,
  ) {
    const tenantId = channel.tenantId;
    const duplicate = await tx.message.findFirst({
      where: { tenantId, channelId: channel.id, externalMessageId: ev.externalMessageId },
      select: { id: true },
    });
    if (duplicate) return null;

    const profileName = ev.handle ?? ev.profileName ?? null;
    let identity = await tx.contactIdentity.findFirst({
      where: { tenantId, channelId: channel.id, externalUserId: ev.externalUserId },
      select: { id: true, contactId: true, profileName: true },
    });
    if (!identity) {
      const contact = await tx.contact.create({
        data: {
          tenantId,
          name: ev.profileName ?? ev.handle ?? null,
          // WhatsApp ids are phone numbers: the card shows it and duplicates are found by it.
          phone:
            channel.type === 'whatsapp' && /^\d{6,15}$/.test(ev.externalUserId)
              ? `+${ev.externalUserId}`
              : null,
        },
      });
      identity = await tx.contactIdentity.create({
        data: {
          tenantId,
          contactId: contact.id,
          channelId: channel.id,
          externalUserId: ev.externalUserId,
          profileName,
        },
        select: { id: true, contactId: true, profileName: true },
      });
    } else if (isCustomer && profileName && identity.profileName !== profileName) {
      await tx.contactIdentity.update({ where: { id: identity.id }, data: { profileName } });
    }

    const settings = isCustomer
      ? await tx.aiSettings.findUnique({
          where: { tenantId },
          select: { defaultMode: true, replyDelaySec: true },
        })
      : null;
    let conversation = await tx.conversation.findFirst({
      where: {
        tenantId,
        channelId: channel.id,
        externalChatId: ev.externalChatId,
        status: { not: 'closed' },
      },
      select: { id: true },
    });
    if (!conversation) {
      conversation = await tx.conversation.create({
        data: {
          tenantId,
          contactId: identity.contactId,
          channelId: channel.id,
          externalChatId: ev.externalChatId,
          mode: initialConversationMode(this.ai.available, settings),
          lastMessageAt: at,
        },
        select: { id: true },
      });
      const period = at.toISOString().slice(0, 7);
      await tx.usageCounter.upsert({
        where: { tenantId_period: { tenantId, period } },
        create: { tenantId, period, conversations: 1 },
        update: { conversations: { increment: 1 } },
      });
    }

    const message = await tx.message.create({
      data: {
        tenantId,
        conversationId: conversation.id,
        channelId: channel.id,
        direction: isCustomer ? 'in' : 'out',
        senderType: isCustomer ? 'contact' : 'operator',
        text: ev.text ?? null,
        attachments: (ev.attachments ?? []) as unknown as Prisma.InputJsonValue,
        externalMessageId: ev.externalMessageId,
        deliveryStatus: isCustomer ? 'delivered' : 'sent',
        createdAt: at,
      },
    });
    await tx.conversation.update({
      where: { id: conversation.id },
      data: isCustomer
        ? {
            lastCustomerMsgAt: at,
            lastMessageAt: at,
            unreadCount: { increment: 1 },
            status: 'open',
          }
        : { lastMessageAt: at },
    });
    const full = (await loadConversation(tx, tenantId, conversation.id))!;
    return { message, conversation: full, replyDelaySec: settings?.replyDelaySec ?? 3 };
  }

  /** Telegram Business, step 1: the owner opened t.me/<shared bot>?start=<token>. */
  private async handleLink(ev: NormalizedEvent): Promise<void> {
    if (!ev.linkToken) return;
    const raw = await this.redis.getdel(telegramLinkKey(ev.linkToken));
    const link = raw ? (JSON.parse(raw) as { tenantId: string; companyName: string }) : null;
    if (link) {
      await this.redis.set(
        telegramOwnerKey(ev.externalUserId),
        link.tenantId,
        'EX',
        TELEGRAM_OWNER_TTL_SEC,
      );
    }
    await this.replyFromSharedBot(
      ev.externalChatId,
      link
        ? `Аккаунт связан с компанией «${link.companyName}» в Javob. Теперь откройте Настройки → ` +
            'Telegram для бизнеса → Чат-боты, добавьте этого бота и разрешите ему отвечать. ' +
            'Сделайте это в течение суток.'
        : 'Ссылка устарела или уже использована. Получите новую в Javob: Каналы → Telegram.',
    );
  }

  /** Telegram Business, step 2: the bot was added, changed or removed in the owner's settings. */
  private async handleConnection(type: ChannelType, ev: NormalizedEvent): Promise<string | null> {
    const state = ev.connection;
    if (!state) return null;
    const active = state.enabled && state.canReply;
    const existing = await this.events.channelByExternalId(type, ev.channelExternalId);

    if (existing) {
      const status = active ? 'active' : 'disconnected';
      const lastError = active
        ? null
        : state.enabled
          ? 'В настройках Telegram у бота нет права отвечать'
          : 'Бот отключён в настройках Telegram для бизнеса';
      await this.prisma.withTenant(existing.tenantId, (tx) =>
        tx.channel.update({
          where: { id: existing.id },
          data: { status, lastError, ...(active ? { connectedAt: new Date() } : {}) },
        }),
      );
      await this.realtime.publish(existing.tenantId, WS_EVENTS.channelStatus, {
        id: existing.id,
        status,
        lastError,
      });
      return existing.id;
    }

    if (!state.enabled) return null;
    const tenantId = await this.redis.get(telegramOwnerKey(ev.externalUserId));
    if (!tenantId) {
      await this.replyFromSharedBot(
        ev.externalChatId,
        'Чтобы бот отвечал от имени вашей компании, сначала откройте ссылку подключения из Javob ' +
          '(Каналы → Telegram → Личный аккаунт), затем добавьте бота снова.',
      );
      return null;
    }
    const id = uuidv7();
    await this.prisma.withTenant(tenantId, (tx) =>
      tx.channel.create({
        data: {
          id,
          tenantId,
          type: 'telegram',
          mode: 'business',
          externalId: ev.channelExternalId,
          name: `Telegram Business${state.ownerName ? ` · ${state.ownerName}` : ''}`,
          status: active ? 'active' : 'disconnected',
          lastError: active ? null : 'В настройках Telegram у бота нет права отвечать',
        },
      }),
    );
    await this.realtime.publish(tenantId, WS_EVENTS.channelStatus, {
      id,
      status: active ? 'active' : 'disconnected',
      lastError: null,
    });
    return id;
  }

  private async replyFromSharedBot(chatId: string, text: string): Promise<void> {
    if (!this.env.TELEGRAM_SHARED_BOT_TOKEN) return;
    try {
      await this.telegramApi.call(this.env.TELEGRAM_SHARED_BOT_TOKEN, 'sendMessage', {
        chat_id: chatId,
        text,
      });
    } catch (error) {
      this.logger.warn(
        `Shared bot reply failed: ${error instanceof Error ? error.message : error}`,
      );
    }
  }
}
