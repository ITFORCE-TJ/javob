import {
  type ChannelMode,
  type ChannelStatus,
  type ChannelType,
  type ConversationMode,
  type ConversationStatus,
  type DeliveryStatus,
  type HandoffReason,
  type MessageDirection,
  type SenderType,
} from './enums.js';
import { type NormalizedAttachment, type OutboundAttachment } from './events.js';

/** Inbox filters: all open, AI is answering, waiting for an operator, assigned to me. */
export const CONVERSATION_FILTERS = ['all', 'ai', 'human', 'mine'] as const;
export type ConversationFilter = (typeof CONVERSATION_FILTERS)[number];

/** One connected channel (GET /api/v1/channels). Secrets are never returned. */
export interface ChannelItem {
  id: string;
  type: ChannelType;
  mode: ChannelMode;
  name: string;
  /** Telegram bot username or business account, for display. */
  externalId: string;
  status: ChannelStatus;
  lastError: string | null;
  connectedAt: string;
}

export interface ContactSummary {
  id: string;
  name: string | null;
  phone: string | null;
  /** Telegram username or other handle from the channel profile. */
  profileName: string | null;
}

export interface ConversationListItem {
  id: string;
  status: ConversationStatus;
  mode: ConversationMode;
  unreadCount: number;
  lastMessageAt: string | null;
  assigneeId: string | null;
  contact: ContactSummary;
  channel: { id: string; type: ChannelType; name: string };
  lastMessage: {
    text: string | null;
    direction: MessageDirection;
    senderType: SenderType;
    hasAttachments: boolean;
  } | null;
}

export interface ConversationPage {
  items: ConversationListItem[];
  /** Pass as `cursor` to get older conversations; null when there are no more. */
  nextCursor: string | null;
}

export interface ConversationDetail extends ConversationListItem {
  createdAt: string;
  lastCustomerMsgAt: string | null;
  /**
   * Whether a free-form reply can be sent now. Telegram Business and Meta channels allow it only
   * within 24 hours of the customer's last message.
   */
  canReply: boolean;
  /** When the reply window closes (null = no window on this channel). */
  replyWindowClosesAt: string | null;
  /** The open handoff (AI passed the conversation to an operator), for the inbox banner. */
  handoff: HandoffInfo | null;
}

export interface HandoffInfo {
  id: string;
  reason: HandoffReason;
  /** Short explanation for the operator (the model's reason or the matched keyword). */
  details: string | null;
  createdAt: string;
}

/** Payload of the `handoff.created` WebSocket event. */
export interface HandoffCreatedEvent extends HandoffInfo {
  conversationId: string;
}

export interface MessageItem {
  id: string;
  conversationId: string;
  direction: MessageDirection;
  senderType: SenderType;
  senderUserId: string | null;
  text: string | null;
  attachments: NormalizedAttachment[] | OutboundAttachment[];
  deliveryStatus: DeliveryStatus;
  errorCode: string | null;
  isDraft: boolean;
  createdAt: string;
}

export interface MessagePage {
  /** Oldest first. */
  items: MessageItem[];
  /** Pass as `before` to load older messages; null when this is the start of the chat. */
  prevCursor: string | null;
}

/** Payload of the `conversation.updated` WebSocket event. */
export type ConversationUpdatedEvent = ConversationListItem;

/** Payload of the `message.created` and `message.status` WebSocket events. */
export type MessageEvent = MessageItem;

/** Payload of `channel.status`. */
export interface ChannelStatusEvent {
  id: string;
  status: ChannelStatus;
  lastError: string | null;
}

/** POST /api/v1/realtime/ticket: single-use, short-lived ticket for the WebSocket handshake. */
export interface RealtimeTicket {
  ticket: string;
  expiresAt: string;
  /** Socket.IO path on the API host. */
  path: string;
}

/** POST /api/v1/channels/telegram/business-link */
export interface TelegramBusinessLink {
  url: string;
  botUsername: string;
  expiresAt: string;
}
