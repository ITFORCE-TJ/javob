import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  type ConversationAssignedEvent,
  type ConversationDetail,
  type ConversationListItem,
  type ConversationNoteItem,
  type ConversationPage,
  type MessageItem,
  type MessagePage,
  WS_EVENTS,
} from '@javob/shared';
import { type AuthContext } from '../auth/auth-context';
import { replyWindow } from '../channels/reply-window';
import { renderTemplate, toWaTemplateItem } from '../channels/wa-templates';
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
  type CreateNoteInput,
  type ListConversationsQuery,
  type ListMessagesQuery,
  type SendDraftInput,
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
      ...(q.filter === 'queue' ? { mode: 'human', assigneeId: null } : {}),
      ...(q.tag ? { tags: { has: q.tag } } : {}),
      // Operators see their own conversations and unassigned ones, never a colleague's.
      ...(auth.role === 'operator' && q.filter !== 'mine' && q.filter !== 'queue'
        ? { OR: [{ assigneeId: null }, { assigneeId: auth.userId }] }
        : {}),
    };
    const rows = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      if (q.cursor) {
        const exists = await tx.conversation.count({ where: { ...where, id: q.cursor } });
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
      this.find(tx, auth, id),
    );
    return toDetail(conversation);
  }

  async messages(auth: AuthContext, id: string, q: ListMessagesQuery): Promise<MessagePage> {
    const rows = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      await this.find(tx, auth, id);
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
    const { message, conversation, removedDrafts } = await this.prisma.withTenant(
      auth.tenantId,
      async (tx) => {
        const current = await this.find(tx, auth, id);
        const template = input.template
          ? await this.resolveTemplate(tx, auth.tenantId, current, input.template)
          : null;
        await this.assertCanSend(tx, auth, current, Boolean(template));
        const now = new Date();
        const removedDrafts = await this.deleteDrafts(tx, auth.tenantId, current.id);
        const message = await tx.message.create({
          data: {
            tenantId: auth.tenantId,
            conversationId: current.id,
            channelId: current.channelId,
            direction: 'out',
            senderType: 'operator',
            senderUserId: auth.userId,
            text: template ? template.text : input.text || null,
            attachments: (input.attachments ?? []) as Prisma.InputJsonValue,
            ...(template ? { template: template.ref as Prisma.InputJsonValue } : {}),
            deliveryStatus: 'pending',
            createdAt: now,
          },
        });
        // In draft mode the operator works next to the AI; otherwise replying takes the chat over.
        const takeOver = current.mode !== 'ai_draft';
        await tx.conversation.update({
          where: { id: current.id },
          data: {
            ...(takeOver ? { mode: 'human', assigneeId: current.assigneeId ?? auth.userId } : {}),
            lastMessageAt: now,
            unreadCount: 0,
            status: 'open',
          },
        });
        await this.resolveHandoffs(tx, auth.tenantId, current.id, auth.userId);
        const conversation = (await loadConversation(tx, auth.tenantId, current.id))!;
        return { message, conversation, removedDrafts };
      },
    );
    await this.publishDraftsRemoved(auth.tenantId, id, removedDrafts);
    return this.enqueueAndPublish(auth, message, conversation);
  }

  /**
   * Sends the AI draft of a conversation (as written or edited). An unedited draft stays an AI
   * message; an edited one becomes the operator's. The conversation keeps its mode.
   */
  async sendDraft(auth: AuthContext, id: string, input: SendDraftInput): Promise<MessageItem> {
    const { message, conversation } = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const current = await this.find(tx, auth, id);
      const draft = await tx.message.findFirst({
        where: { tenantId: auth.tenantId, conversationId: current.id, isDraft: true },
        orderBy: { createdAt: 'desc' },
      });
      if (!draft) throw notFound('This conversation has no AI draft');
      await this.assertCanSend(tx, auth, current);
      const edited = input.text !== undefined && input.text !== draft.text;
      const now = new Date();
      const message = await tx.message.update({
        where: { id: draft.id },
        data: {
          isDraft: false,
          text: edited ? input.text : draft.text,
          senderType: edited ? 'operator' : 'ai',
          senderUserId: auth.userId,
          deliveryStatus: 'pending',
          createdAt: now,
        },
      });
      await tx.message.deleteMany({
        where: { tenantId: auth.tenantId, conversationId: current.id, isDraft: true },
      });
      await tx.conversation.update({
        where: { id: current.id },
        data: { lastMessageAt: now, unreadCount: 0, status: 'open', aiFailuresInRow: 0 },
      });
      const conversation = (await loadConversation(tx, auth.tenantId, current.id))!;
      return { message, conversation };
    });
    return this.enqueueAndPublish(auth, message, conversation);
  }

  /** Throws the AI draft away (the operator answers themselves or not at all). */
  async rejectDraft(auth: AuthContext, id: string): Promise<void> {
    const removed = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const current = await this.find(tx, auth, id);
      const ids = await this.deleteDrafts(tx, auth.tenantId, current.id);
      if (ids.length === 0) throw notFound('This conversation has no AI draft');
      return ids;
    });
    await this.publishDraftsRemoved(auth.tenantId, id, removed);
  }

  private async enqueueAndPublish(
    auth: AuthContext,
    message: Prisma.MessageGetPayload<object>,
    conversation: ConversationWithInclude,
  ): Promise<MessageItem> {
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
    let assignedNow: ConversationWithInclude | null = null;
    try {
      conversation = await this.prisma.withTenant(auth.tenantId, async (tx) => {
        const current = await this.find(tx, auth, id);
        const data: Prisma.ConversationUpdateInput = {};
        if (input.mode) data.mode = input.mode;
        if (input.mode && input.mode !== 'human' && current.mode === 'human') {
          // Back to the AI: it answers only unassigned chats, and earlier failures are forgotten.
          data.assignee = { disconnect: true };
          data.aiFailuresInRow = 0;
          await this.resolveHandoffs(tx, auth.tenantId, current.id, auth.userId);
        }
        if (input.mode === 'human' || input.status === 'closed') {
          await this.deleteDrafts(tx, auth.tenantId, current.id);
        }
        if (input.status === 'closed' && current.status !== 'closed') {
          data.status = 'closed';
          data.closedAt = new Date();
        }
        if (input.status === 'open' && current.status === 'closed') {
          data.status = 'open';
          data.closedAt = null;
        }
        if (input.assignee !== undefined && input.assignee !== null) {
          const target = input.assignee === 'me' ? auth.userId : input.assignee;
          await this.assertCanAssign(tx, auth, current, target);
          data.assignee = { connect: { id: target } };
          if (!input.mode) data.mode = 'human';
        }
        if (input.assignee === null) data.assignee = { disconnect: true };
        if (input.tags) data.tags = input.tags;
        await tx.conversation.update({ where: { id: current.id }, data });
        const updated = (await loadConversation(tx, auth.tenantId, current.id))!;
        assignedNow =
          updated.assigneeId !== current.assigneeId && updated.assigneeId ? updated : null;
        return updated;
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
    const item = toListItem(conversation);
    await this.realtime.publish(auth.tenantId, WS_EVENTS.conversationUpdated, item);
    if (assignedNow) {
      const event: ConversationAssignedEvent = {
        conversationId: conversation.id,
        assigneeId: conversation.assigneeId,
        byUserId: auth.userId,
        contactName: item.contact.name ?? item.contact.profileName,
        channelType: item.channel.type,
      };
      await this.realtime.publish(auth.tenantId, WS_EVENTS.conversationAssigned, event);
    }
    return toDetail(conversation);
  }

  /**
   * Operators take unassigned conversations for themselves (or keep their own); owners and admins
   * give a conversation to anyone in the company, also taking it from a colleague.
   */
  private async assertCanAssign(
    tx: TenantTx,
    auth: AuthContext,
    current: ConversationWithInclude,
    target: string,
  ): Promise<void> {
    const manager = auth.role !== 'operator';
    if (!manager && target !== auth.userId) {
      throw apiError(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'Only owners and admins assign others');
    }
    if (!manager && current.assigneeId && current.assigneeId !== auth.userId) {
      throw apiError(
        HttpStatus.CONFLICT,
        'ASSIGNED_TO_OTHER',
        'Another team member has this conversation',
        { assigneeId: current.assigneeId },
      );
    }
    const user = await tx.user.count({ where: { id: target, tenantId: auth.tenantId } });
    if (!user) throw notFound('User not found');
  }

  // ---------------------------------------------------------------- internal notes

  async listNotes(auth: AuthContext, id: string): Promise<ConversationNoteItem[]> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      await this.find(tx, auth, id);
      const rows = await tx.conversationNote.findMany({
        where: { tenantId: auth.tenantId, conversationId: id },
        include: { author: { select: { name: true } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 500,
      });
      return rows.map(toNoteItem);
    });
  }

  async addNote(
    auth: AuthContext,
    id: string,
    input: CreateNoteInput,
  ): Promise<ConversationNoteItem> {
    const note = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const current = await this.find(tx, auth, id);
      const row = await tx.conversationNote.create({
        data: {
          tenantId: auth.tenantId,
          conversationId: current.id,
          authorId: auth.userId,
          text: input.text,
        },
        include: { author: { select: { name: true } } },
      });
      return toNoteItem(row);
    });
    await this.realtime.publish(auth.tenantId, WS_EVENTS.noteCreated, note);
    return note;
  }

  /** The author deletes their note; owners and admins delete any. */
  async deleteNote(auth: AuthContext, id: string, noteId: string): Promise<void> {
    await this.prisma.withTenant(auth.tenantId, async (tx) => {
      await this.find(tx, auth, id);
      const note = isUuid(noteId)
        ? await tx.conversationNote.findFirst({
            where: { id: noteId, tenantId: auth.tenantId, conversationId: id },
            select: { id: true, authorId: true },
          })
        : null;
      if (!note) throw notFound('Note not found');
      if (auth.role === 'operator' && note.authorId !== auth.userId) {
        throw apiError(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'Only the author can delete this note');
      }
      await tx.conversationNote.delete({ where: { id: note.id } });
    });
    await this.realtime.publish(auth.tenantId, WS_EVENTS.noteDeleted, {
      conversationId: id,
      id: noteId,
    });
  }

  async markRead(auth: AuthContext, id: string): Promise<ConversationListItem> {
    const conversation = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const current = await this.find(tx, auth, id);
      if (current.unreadCount === 0) return current;
      await tx.conversation.update({ where: { id: current.id }, data: { unreadCount: 0 } });
      return (await loadConversation(tx, auth.tenantId, current.id))!;
    });
    const item = toListItem(conversation);
    await this.realtime.publish(auth.tenantId, WS_EVENTS.conversationUpdated, item);
    return item;
  }

  /** An approved WhatsApp template of this conversation's channel, rendered with the parameters. */
  private async resolveTemplate(
    tx: TenantTx,
    tenantId: string,
    current: ConversationWithInclude,
    input: { templateId: string; params: string[] },
  ): Promise<{ text: string; ref: { name: string; language: string; params: string[] } }> {
    if (current.channel.type !== 'whatsapp') {
      throw apiError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_FAILED',
        'Templates exist only in WhatsApp',
      );
    }
    const row = await tx.waTemplate.findFirst({
      where: { id: input.templateId, tenantId, channelId: current.channelId },
    });
    if (!row) throw notFound('Template not found');
    if (row.status !== 'approved') {
      throw apiError(HttpStatus.CONFLICT, 'CONFLICT', 'Meta has not approved this template');
    }
    const item = toWaTemplateItem(row);
    if (input.params.length !== item.paramCount) {
      throw apiError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'VALIDATION_FAILED',
        `This template needs ${item.paramCount} parameter(s)`,
      );
    }
    return {
      text: renderTemplate(item.body, input.params) || `[Шаблон ${row.name}]`,
      ref: { name: row.name, language: row.language, params: input.params },
    };
  }

  private async assertCanSend(
    tx: TenantTx,
    auth: AuthContext,
    current: ConversationWithInclude,
    withTemplate = false,
  ): Promise<void> {
    const tenantId = auth.tenantId;
    if (current.status === 'closed') {
      throw apiError(HttpStatus.CONFLICT, 'CONFLICT', 'Conversation is closed');
    }
    // Two people never answer one customer at once: take the conversation first.
    if (current.assigneeId && current.assigneeId !== auth.userId) {
      throw apiError(
        HttpStatus.CONFLICT,
        'ASSIGNED_TO_OTHER',
        'Another team member has this conversation; take it first',
        { assigneeId: current.assigneeId },
      );
    }
    const channel = await tx.channel.findFirst({
      where: { id: current.channelId, tenantId },
      select: { status: true, type: true, mode: true },
    });
    if (!channel || channel.status === 'disconnected') {
      throw apiError(HttpStatus.CONFLICT, 'CHANNEL_DISCONNECTED', 'Channel is disconnected');
    }
    if (withTemplate) return; // WhatsApp accepts approved templates at any time
    const window = replyWindow(channel, current.lastCustomerMsgAt);
    if (window.needsTemplate) {
      throw apiError(
        HttpStatus.CONFLICT,
        'TEMPLATE_REQUIRED',
        'The customer wrote more than 24 hours ago; WhatsApp accepts only an approved template now',
      );
    }
    if (!window.canReply) {
      throw apiError(
        HttpStatus.CONFLICT,
        'WINDOW_CLOSED',
        'The customer wrote more than 24 hours ago; this channel does not allow a reply now',
      );
    }
  }

  /** Deletes unsent AI drafts; returns their ids for the realtime event. */
  private async deleteDrafts(
    tx: TenantTx,
    tenantId: string,
    conversationId: string,
  ): Promise<string[]> {
    const drafts = await tx.message.findMany({
      where: { tenantId, conversationId, isDraft: true },
      select: { id: true },
    });
    if (drafts.length === 0) return [];
    await tx.message.deleteMany({ where: { tenantId, conversationId, isDraft: true } });
    return drafts.map((d) => d.id);
  }

  private async resolveHandoffs(
    tx: TenantTx,
    tenantId: string,
    conversationId: string,
    userId: string,
  ): Promise<void> {
    await tx.handoff.updateMany({
      where: { tenantId, conversationId, resolvedAt: null },
      data: { resolvedAt: new Date(), resolvedById: userId },
    });
  }

  private async publishDraftsRemoved(
    tenantId: string,
    conversationId: string,
    messageIds: string[],
  ): Promise<void> {
    for (const messageId of messageIds) {
      await this.realtime.publish(tenantId, WS_EVENTS.aiDraftRemoved, {
        conversationId,
        messageId,
      });
    }
  }

  /** The conversation if the caller may see it (operators: their own or unassigned ones). */
  private async find(
    tx: TenantTx,
    auth: AuthContext,
    id: string,
  ): Promise<ConversationWithInclude> {
    if (!isUuid(id)) throw notFound('Conversation not found');
    const conversation = await loadConversation(tx, auth.tenantId, id);
    if (!conversation) throw notFound('Conversation not found');
    if (
      auth.role === 'operator' &&
      conversation.assigneeId &&
      conversation.assigneeId !== auth.userId
    ) {
      throw notFound('Conversation not found');
    }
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

function toNoteItem(row: {
  id: string;
  conversationId: string;
  authorId: string | null;
  text: string;
  createdAt: Date;
  author: { name: string } | null;
}): ConversationNoteItem {
  return {
    id: row.id,
    conversationId: row.conversationId,
    authorId: row.authorId,
    authorName: row.author?.name ?? null,
    text: row.text,
    createdAt: row.createdAt.toISOString(),
  };
}
