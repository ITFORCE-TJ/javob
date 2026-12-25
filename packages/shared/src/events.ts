import { type DeliveryStatus } from './enums.js';

/**
 * What every channel adapter turns an incoming webhook payload into.
 * The ingest worker only ever sees this shape, never a raw Telegram or Meta payload.
 */
export interface NormalizedEvent {
  /**
   * message = customer wrote; echo = the business itself wrote from its own app (shown, never sent
   * to the AI); status = delivery receipt; connection = a channel was connected or changed (Telegram
   * Business); link = a company owner opened the shared bot with a link token (Telegram Business);
   * template = Meta reviewed a WhatsApp message template (approved, rejected...).
   */
  kind: 'message' | 'status' | 'echo' | 'connection' | 'link' | 'template';
  /** phone_number_id, page_id, ig_id, bot id or business_connection id */
  channelExternalId: string;
  /** wa_id, PSID, IGSID, Telegram user id */
  externalUserId: string;
  externalChatId: string;
  externalMessageId?: string;
  text?: string;
  attachments?: NormalizedAttachment[];
  status?: Exclude<DeliveryStatus, 'pending'>;
  /**
   * kind = 'status' without externalMessageId (Messenger): every outgoing message of the chat sent
   * at or before this Unix time in ms has reached this status.
   */
  watermark?: number;
  /** kind = 'status', status = 'failed': the channel's error code (e.g. WhatsApp 131047). */
  errorCode?: string;
  profileName?: string;
  /** Username or handle on the channel, e.g. "@aziz" (Telegram). */
  handle?: string;
  /** Unix time in milliseconds */
  timestamp: number;
  /** kind = 'connection': state of the connection (Telegram Business). */
  connection?: { enabled: boolean; canReply: boolean; ownerName?: string };
  /** kind = 'link': the token from `/start <token>`. */
  linkToken?: string;
  /** kind = 'template': Meta's template id and the review result. */
  template?: {
    metaTemplateId: string;
    status: 'approved' | 'rejected' | 'pending';
    reason?: string;
  };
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
  attachments?: OutboundAttachment[];
  /** WhatsApp template, required outside the 24-hour window */
  template?: { name: string; language: string; params: string[] };
  /**
   * Messenger / Instagram: an operator answers 24 hours to 7 days after the customer's last
   * message; sent with the HUMAN_AGENT tag.
   */
  humanAgent?: boolean;
}

/** A file sent by URL (the channel downloads it). The text, if any, becomes its caption. */
export interface OutboundAttachment {
  type: 'image' | 'document';
  url: string;
  fileName?: string;
}

/** WebSocket events sent from the server to the web app. */
export const WS_EVENTS = {
  messageCreated: 'message.created',
  messageStatus: 'message.status',
  conversationUpdated: 'conversation.updated',
  aiDraft: 'ai.draft',
  aiDraftRemoved: 'ai.draft.removed',
  handoffCreated: 'handoff.created',
  channelStatus: 'channel.status',
  typing: 'typing',
  presence: 'presence',
  conversationAssigned: 'conversation.assigned',
  noteCreated: 'note.created',
  noteDeleted: 'note.deleted',
  /** A contact was merged into another one: the web app reloads cards that show `sourceId`. */
  contactMerged: 'contact.merged',
} as const;
export type WsEventName = (typeof WS_EVENTS)[keyof typeof WS_EVENTS];
