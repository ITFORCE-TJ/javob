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

/**
 * Inbox filters: all open, AI is answering, with an operator, assigned to me, in the shared queue
 * (with an operator but nobody took it). Operators never see conversations assigned to others.
 */
export const CONVERSATION_FILTERS = ['all', 'ai', 'human', 'mine', 'queue'] as const;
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
  /** Conversation tags (the customer's own tags are on the contact). */
  tags: string[];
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
  /**
   * WhatsApp after the 24-hour window: only an approved message template can be sent
   * (POST /conversations/:id/messages with `template`).
   */
  needsTemplate: boolean;
  /**
   * Messenger / Instagram 24 hours to 7 days after the customer's last message: an operator may
   * still reply (sent with the HUMAN_AGENT tag); the AI may not.
   */
  humanAgentWindow: boolean;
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
  /** A WhatsApp template message: which template; `text` holds its rendered body. */
  template: { name: string; language: string } | null;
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

/** GET /api/v1/channels/meta/config: which Meta channels the server can connect, and the public ids the web app needs. */
export interface MetaChannelsConfig {
  /** WhatsApp Embedded Signup (Facebook JS SDK). null = not configured on the server. */
  whatsapp: { appId: string; configId: string; graphVersion: string } | null;
  instagram: boolean;
  messenger: boolean;
}

/** GET /api/v1/channels/{instagram|messenger}/oauth-url */
export interface OAuthStart {
  /** Open this address in the browser (same tab); the provider returns to the web app afterwards. */
  url: string;
  expiresAt: string;
}

/** POST /api/v1/channels/whatsapp: what Embedded Signup returned in the browser. */
export interface ConnectWhatsAppInput {
  /** Code from FB.login (valid about 30 seconds). */
  code: string;
  wabaId: string;
  phoneNumberId: string;
}

/** GET /api/v1/channels/messenger/pages?selection=...: pages the user can connect. */
export interface MessengerPageOption {
  id: string;
  name: string;
  /** Already connected to Javob (this company or another one). */
  connected: boolean;
}

export const WA_TEMPLATE_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type WaTemplateStatus = (typeof WA_TEMPLATE_STATUSES)[number];

/** GET /api/v1/channels/:id/wa-templates */
export interface WaTemplateItem {
  id: string;
  channelId: string;
  name: string;
  language: string;
  category: string;
  status: WaTemplateStatus;
  /** Body text with {{1}}, {{2}} placeholders. */
  body: string;
  /** How many {{n}} parameters the body needs. */
  paramCount: number;
}
