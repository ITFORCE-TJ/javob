import {
  type ConversationDetail,
  type ConversationListItem,
  type MessageItem,
  type NormalizedAttachment,
  type OutboundAttachment,
} from '@javob/shared';
import { type Prisma } from '../generated/prisma/client';
import { replyWindow } from '../channels/reply-window';

/** Prisma include that every inbox read uses, so list rows, details and events have one shape. */
export const conversationInclude = {
  contact: {
    select: {
      id: true,
      name: true,
      phone: true,
      identities: { select: { channelId: true, profileName: true }, take: 5 },
    },
  },
  channel: { select: { id: true, type: true, mode: true, name: true } },
  messages: {
    where: { isDraft: false },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 1,
    select: { text: true, direction: true, senderType: true, attachments: true },
  },
  handoffs: {
    where: { resolvedAt: null },
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: { id: true, reason: true, details: true, createdAt: true },
  },
} satisfies Prisma.ConversationInclude;

export type ConversationWithInclude = Prisma.ConversationGetPayload<{
  include: typeof conversationInclude;
}>;

type MessageRow = Prisma.MessageGetPayload<object>;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function toListItem(c: ConversationWithInclude): ConversationListItem {
  const last = c.messages[0];
  const identity = c.contact.identities.find((i) => i.channelId === c.channelId);
  return {
    id: c.id,
    status: c.status,
    mode: c.mode,
    unreadCount: c.unreadCount,
    lastMessageAt: iso(c.lastMessageAt),
    assigneeId: c.assigneeId,
    tags: c.tags,
    contact: {
      id: c.contact.id,
      name: c.contact.name,
      phone: c.contact.phone,
      profileName: identity?.profileName ?? null,
    },
    channel: { id: c.channel.id, type: c.channel.type, name: c.channel.name },
    lastMessage: last
      ? {
          text: last.text,
          direction: last.direction,
          senderType: last.senderType,
          hasAttachments: Array.isArray(last.attachments) && last.attachments.length > 0,
        }
      : null,
  };
}

export function toDetail(c: ConversationWithInclude, now = new Date()): ConversationDetail {
  const window = replyWindow(c.channel, c.lastCustomerMsgAt, now);
  return {
    ...toListItem(c),
    createdAt: c.createdAt.toISOString(),
    lastCustomerMsgAt: iso(c.lastCustomerMsgAt),
    canReply: window.canReply,
    replyWindowClosesAt: iso(window.closesAt),
    needsTemplate: window.needsTemplate,
    humanAgentWindow: window.humanAgent,
    handoff: c.handoffs[0]
      ? {
          id: c.handoffs[0].id,
          reason: c.handoffs[0].reason,
          details: c.handoffs[0].details,
          createdAt: c.handoffs[0].createdAt.toISOString(),
        }
      : null,
  };
}

export function toMessageItem(m: MessageRow): MessageItem {
  return {
    id: m.id,
    conversationId: m.conversationId,
    direction: m.direction,
    senderType: m.senderType,
    senderUserId: m.senderUserId,
    text: m.text,
    attachments: (Array.isArray(m.attachments) ? m.attachments : []) as unknown as
      NormalizedAttachment[] | OutboundAttachment[],
    deliveryStatus: m.deliveryStatus,
    errorCode: m.errorCode,
    isDraft: m.isDraft,
    template: templateRef(m.template),
    createdAt: m.createdAt.toISOString(),
  };
}

function templateRef(value: unknown): MessageItem['template'] {
  if (!value || typeof value !== 'object') return null;
  const t = value as { name?: unknown; language?: unknown };
  return typeof t.name === 'string' && typeof t.language === 'string'
    ? { name: t.name, language: t.language }
    : null;
}
