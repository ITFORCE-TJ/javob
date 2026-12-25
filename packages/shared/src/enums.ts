/**
 * Domain enums. Keep values in sync with the Prisma enums in apps/api/prisma/schema.prisma.
 */
export const CHANNEL_TYPES = ['telegram', 'whatsapp', 'instagram', 'messenger'] as const;
export type ChannelType = (typeof CHANNEL_TYPES)[number];

/** bot = company's own Telegram bot, business = Telegram Business connection, cloud = Meta Cloud API. */
export const CHANNEL_MODES = ['bot', 'business', 'cloud'] as const;
export type ChannelMode = (typeof CHANNEL_MODES)[number];

export const CHANNEL_STATUSES = ['active', 'error', 'disconnected'] as const;
export type ChannelStatus = (typeof CHANNEL_STATUSES)[number];

export const USER_ROLES = ['owner', 'admin', 'operator'] as const;
export type UserRole = (typeof USER_ROLES)[number];

/** ai = AI answers itself, ai_draft = AI drafts and an operator approves, human = operator only. */
export const CONVERSATION_MODES = ['ai', 'ai_draft', 'human'] as const;
export type ConversationMode = (typeof CONVERSATION_MODES)[number];

export const CONVERSATION_STATUSES = ['open', 'pending', 'closed'] as const;
export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number];

export const MESSAGE_DIRECTIONS = ['in', 'out'] as const;
export type MessageDirection = (typeof MESSAGE_DIRECTIONS)[number];

export const SENDER_TYPES = ['contact', 'ai', 'operator', 'system'] as const;
export type SenderType = (typeof SENDER_TYPES)[number];

export const DELIVERY_STATUSES = ['pending', 'sent', 'delivered', 'read', 'failed'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const HANDOFF_REASONS = [
  'keyword',
  'low_confidence',
  'no_knowledge',
  'failures',
  'request',
  'error',
  /** The company's daily AI spending limit is used up; operators answer until tomorrow. */
  'budget',
] as const;
export type HandoffReason = (typeof HANDOFF_REASONS)[number];

export const LANGUAGES = ['ru', 'tg'] as const;
export type Language = (typeof LANGUAGES)[number];

export const KB_SOURCE_TYPES = ['file', 'url', 'text'] as const;
export type KbSourceType = (typeof KB_SOURCE_TYPES)[number];

export const KB_DOCUMENT_STATUSES = ['processing', 'ready', 'error'] as const;
export type KbDocumentStatus = (typeof KB_DOCUMENT_STATUSES)[number];

export const AI_DECISIONS = ['reply', 'handoff', 'draft', 'failed'] as const;
export type AiDecision = (typeof AI_DECISIONS)[number];
