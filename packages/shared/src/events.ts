import { type DeliveryStatus } from './enums.js';

/**
 * What every channel adapter turns an incoming webhook payload into.
 * The ingest worker only ever sees this shape, never a raw Telegram or Meta payload.
 */
export interface NormalizedEvent {
  kind: 'message' | 'status' | 'echo' | 'connection';
  /** phone_number_id, page_id, ig_id, bot id or business_connection id */
  channelExternalId: string;
  /** wa_id, PSID, IGSID, Telegram user id */
  externalUserId: string;
  externalChatId: string;
  externalMessageId?: string;
  text?: string;
  attachments?: NormalizedAttachment[];
  status?: Exclude<DeliveryStatus, 'pending'>;
  profileName?: string;
  /** Unix time in milliseconds */
  timestamp: number;
}

export interface NormalizedAttachment {
  type: 'image' | 'video' | 'audio' | 'document' | 'sticker' | 'other';
  /** Channel-side reference (file_id, media id or URL) used by adapter.downloadMedia */
  ref: string;
  mime?: string;
  fileName?: string;
}

/** What the outbound worker hands to an adapter. */
export interface OutboundMessage {
  externalChatId: string;
  text?: string;
  attachments?: { type: NormalizedAttachment['type']; url: string; fileName?: string }[];
  /** WhatsApp template, required outside the 24-hour window */
  template?: { name: string; language: string; params: string[] };
}

/** WebSocket events sent from the server to the web app. */
export const WS_EVENTS = {
  messageCreated: 'message.created',
  messageStatus: 'message.status',
  conversationUpdated: 'conversation.updated',
  aiDraft: 'ai.draft',
  handoffCreated: 'handoff.created',
  channelStatus: 'channel.status',
  typing: 'typing',
  presence: 'presence',
} as const;
export type WsEventName = (typeof WS_EVENTS)[keyof typeof WS_EVENTS];
