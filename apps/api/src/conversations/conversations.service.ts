import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  type ConversationDetail,
  type ConversationListItem,
  type ConversationPage,
  type MessageItem,
  type MessagePage,
  WS_EVENTS,
} from '@javob/shared';
import { type AuthContext } from '../auth/auth-context';
import { replyWindow } from '../channels/reply-window';
import { apiError, isUniqueViolation, notFound } from '../common/errors';
import { isUuid } from '../common/uuid7';
import { type Prisma } from '../generated/prisma/client';
import { PrismaService, type TenantTx } from '../prisma/prisma.service';
import { QueueService } from '../queues/queues.module';
import { RealtimePublisher } from '../realtime/realtime.publisher';
import {
  conversationInclude,
  type ConversationWithInclude,
  toDetail,
  toListItem,
  toMessageItem,
} from './conversation.mapper';
import {
  type ListConversationsQuery,
  type ListMessagesQuery,
  type SendMessageInput,
  type UpdateConversationInput,
} from './conversations.schemas';

/** Loads one conversation of the tenant with the inbox include, for events after a change. */
export async function loadConversation(
  tx: TenantTx,
  tenantId: string,
  id: string,
): Promise<ConversationWithInclude | null> {
  return tx.conversation.findFirst({ where: { id, tenantId }, include: conversationInclude });
}

/** Inbox: conversations, their messages and operator replies. Tenant comes from the token only. */
@Injectable()
export class ConversationsService {
  private readonly logger = new Logger(ConversationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: QueueService,
    private readonly realtime: RealtimePublisher,
  ) {}

  async list(auth: AuthContext, q: ListConversationsQuery): Promise<ConversationPage> {
    const where: Prisma.ConversationWhereInput = {
      tenantId: auth.tenantId,
      status: q.status === 'closed' ? 'closed' : { in: ['open', 'pending'] },
      ...(q.filter === 'ai' ? { mode: { in: ['ai', 'ai_draft'] } } : {}),
      ...(q.filter === 'human' ? { mode: 'human' } : {}),
      ...(q.filter === 'mine' ? { assigneeId: auth.userId } : {}),
    };
    const rows = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      if (q.cursor) {
        const exists = await tx.conversation.count({
          where: { id: q.cursor, tenantId: auth.tenantId },
        });
        if (!exists) return [];
      }
      return tx.conversation.findMany({
        where,
        include: conversationInclude,
        orderBy: [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
        take: q.limit + 1,
        ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      });
    });
    const page = rows.slice(0, q.limit);
    return {
      items: page.map(toListItem),
      nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null,
    };
  }

  async get(auth: AuthContext, id: string): Promise<ConversationDetail> {
    const conversation = await this.prisma.withTenant(auth.tenantId, (tx) =>
      this.find(tx, auth.tenantId, id),
    );
    return toDetail(conversation);
  }

  async messages(auth: AuthContext, id: string, q: ListMessagesQuery): Promise<MessagePage> {
    const rows = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      await this.find(tx, auth.tenantId, id);
      if (q.before) {
        const exists = await tx.message.count({
          where: { id: q.before, tenantId: auth.tenantId, conversationId: id },
        });
        if (!exists) throw notFound('Message not found');
      }
      return tx.message.findMany({
        where: { tenantId: auth.tenantId, conversationId: id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: q.limit + 1,
        ...(q.before ? { cursor: { id: q.before }, skip: 1 } : {}),
      });
    });
    const page = rows.slice(0, q.limit);
    return {
      items: page.reverse().map(toMessageItem),
      prevCursor: rows.length > q.limit ? (page[0]?.id ?? null) : null,
    };
  }

  /**
   * Operator reply: stored as pending, sent by the `outbound` worker. Replying takes the
   * conversation over (mode human) and assigns it to the operator if nobody has it.
   */
  async send(auth: AuthContext, id: string, input: SendMessageInput): Promise<MessageItem> {
    const { message, conversation } = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const current = await this.find(tx, auth.tenantId, id);
      if (current.status === 'closed') {
        throw apiError(HttpStatus.CONFLICT, 'CONFLICT', 'Conversation is closed');
      }
      const channel = await tx.channel.findFirst({
        where: { id: current.channelId, tenantId: auth.tenantId },
        select: { status: true, type: true, mode: true },
      });
      if (!channel || channel.status === 'disconnected') {
        throw apiError(HttpStatus.CONFLICT, 'CHANNEL_DISCONNECTED', 'Channel is disconnected');
      }
      if (!replyWindow(channel, current.lastCustomerMsgAt).canReply) {
        throw apiError(
          HttpStatus.CONFLICT,
          'WINDOW_CLOSED',
          'The customer wrote more than 24 hours ago; this channel does not allow a reply now',
        );
      }
      const now = new Date();
      const message = await tx.message.create({
        data: {
          tenantId: auth.tenantId,
          conversationId: current.id,
          channelId: current.channelId,
          direction: 'out',
          senderType: 'operator',
          senderUserId: auth.userId,
          text: input.text || null,
          attachments: (input.attachments ?? []) as Prisma.InputJsonValue,
          deliveryStatus: 'pending',
          createdAt: now,
        },
      });
      await tx.conversation.update({
        where: { id: current.id },
        data: {
          mode: 'human',
          assigneeId: current.assigneeId ?? auth.userId,
          lastMessageAt: now,
          unreadCount: 0,
          status: 'open',
        },
      });
      const conversation = (await loadConversation(tx, auth.tenantId, current.id))!;
      return { message, conversation };
    });

    try {
      await this.queues.enqueueOutbound(auth.tenantId, message.id);
    } catch (error) {
      this.logger.error(`Could not enqueue message ${message.id}: ${String(error)}`);
      const failed = await this.prisma.withTenant(auth.tenantId, (tx) =>
        tx.message.update({
          where: { id: message.id },
          data: { deliveryStatus: 'failed', errorCode: 'QUEUE_UNAVAILABLE' },
        }),
      );
      await this.publish(auth.tenantId, conversation, toMessageItem(failed));
      throw apiError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'INTERNAL',
        'Sending is unavailable, try again',
      );
    }
    const item = toMessageItem(message);
    await this.publish(auth.tenantId, conversation, item);
    return item;
  }

  async update(
    auth: AuthContext,
    id: string,
    input: UpdateConversationInput,
  ): Promise<ConversationDetail> {
    let conversation: ConversationWithInclude;
    try {
      conversation = await this.prisma.withTenant(auth.tenantId, async (tx) => {
        const current = await this.find(tx, auth.tenantId, id);
        const data: Prisma.ConversationUpdateInput = {};
        if (input.mode) data.mode = input.mode;
        if (input.status === 'closed' && current.status !== 'closed') {
          data.status = 'closed';
          data.closedAt = new Date();
        }
        if (input.status === 'open' && current.status === 'closed') {
          data.status = 'open';
          data.closedAt = null;
        }
        if (input.assignee === 'me') data.assignee = { connect: { id: auth.userId } };
        if (input.assignee === null) data.assignee = { disconnect: true };
        await tx.conversation.update({ where: { id: current.id }, data });
        return (await loadConversation(tx, auth.tenantId, current.id))!;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw apiError(
          HttpStatus.CONFLICT,
          'CONFLICT',
          'This chat already has an open conversation; open that one instead',
        );
      }
      throw error;
    }
    await this.realtime.publish(
      auth.tenantId,
      WS_EVENTS.conversationUpdated,
      toListItem(conversation),
    );
    return toDetail(conversation);
  }

  async markRead(auth: AuthContext, id: string): Promise<ConversationListItem> {
    const conversation = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const current = await this.find(tx, auth.tenantId, id);
      if (current.unreadCount === 0) return current;
      await tx.conversation.update({ where: { id: current.id }, data: { unreadCount: 0 } });
      return (await loadConversation(tx, auth.tenantId, current.id))!;
    });
    const item = toListItem(conversation);
    await this.realtime.publish(auth.tenantId, WS_EVENTS.conversationUpdated, item);
    return item;
  }

  private async find(tx: TenantTx, tenantId: string, id: string): Promise<ConversationWithInclude> {
    if (!isUuid(id)) throw notFound('Conversation not found');
    const conversation = await loadConversation(tx, tenantId, id);
    if (!conversation) throw notFound('Conversation not found');
    return conversation;
  }

  private async publish(
    tenantId: string,
    conversation: ConversationWithInclude,
    message: MessageItem,
  ): Promise<void> {
    await this.realtime.publish(tenantId, WS_EVENTS.messageCreated, message);
    await this.realtime.publish(tenantId, WS_EVENTS.conversationUpdated, toListItem(conversation));
  }
}
