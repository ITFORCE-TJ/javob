import { type NormalizedAttachment, type NormalizedEvent } from '@javob/shared';

/**
 * Messenger Platform and Instagram messaging webhooks share one shape:
 * `{ object: 'page' | 'instagram', entry: [{ id, time, messaging: [...] }] }`, where entry.id is
 * the page id (Messenger) or the Instagram professional account id (Instagram). Each messaging
 * item is a message, an echo of the business's own message, a postback, a delivery or a read.
 */

interface MessagingItem {
  sender?: { id?: string };
  recipient?: { id?: string };
  timestamp?: number;
  message?: {
    mid?: string;
    text?: string;
    is_echo?: boolean;
    is_deleted?: boolean;
    is_unsupported?: boolean;
    app_id?: number | string;
    attachments?: { type?: string; payload?: { url?: string; title?: string } | null }[];
  };
  postback?: { mid?: string; title?: string; payload?: string };
  delivery?: { mids?: string[]; watermark?: number };
  read?: { watermark?: number; mid?: string };
}

export interface MessagingNormalizeOptions {
  /** 'page' for Messenger, 'instagram' for Instagram. Payloads of another object are ignored. */
  object: 'page' | 'instagram';
  /** Echoes of messages our own app sent (app_id) are skipped: the outbound worker stores them. */
  ownAppIds?: readonly string[];
}

const ATTACHMENT_TYPES: Record<string, NormalizedAttachment['type']> = {
  image: 'image',
  video: 'video',
  audio: 'audio',
  file: 'document',
  ig_reel: 'video',
  reel: 'video',
  sticker: 'sticker',
  animated_image_share: 'image',
};

function attachments(
  list: NonNullable<MessagingItem['message']>['attachments'],
): NormalizedAttachment[] {
  const out: NormalizedAttachment[] = [];
  for (const a of list ?? []) {
    const url = a?.payload?.url;
    if (!url) continue;
    out.push({ type: ATTACHMENT_TYPES[a.type ?? ''] ?? 'other', ref: url });
  }
  return out;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value
    ? value
    : typeof value === 'number'
      ? String(value)
      : undefined;
}

export function normalizeMessaging(
  payload: unknown,
  options: MessagingNormalizeOptions,
): NormalizedEvent[] {
  const body = payload as { object?: unknown; entry?: unknown } | null;
  if (!body || body.object !== options.object || !Array.isArray(body.entry)) return [];
  const own = new Set(options.ownAppIds ?? []);
  const events: NormalizedEvent[] = [];

  for (const entry of body.entry as { id?: unknown; messaging?: unknown }[]) {
    if (!entry || !Array.isArray(entry.messaging)) continue;
    const entryId = str(entry.id);
    for (const item of entry.messaging as MessagingItem[]) {
      try {
        const ev = normalizeItem(item, entryId, own);
        events.push(...ev);
      } catch {
        // Unknown shape: skip this item, keep the rest of the batch.
      }
    }
  }
  return events;
}

function normalizeItem(
  item: MessagingItem,
  entryId: string | undefined,
  own: Set<string>,
): NormalizedEvent[] {
  const sender = str(item.sender?.id);
  const recipient = str(item.recipient?.id);
  const timestamp = typeof item.timestamp === 'number' ? item.timestamp : Date.now();
  if (!sender || !recipient) return [];

  if (item.message) {
    const m = item.message;
    if (!m.mid || m.is_deleted) return [];
    if (m.is_echo) {
      if (m.app_id !== undefined && own.has(String(m.app_id))) return [];
      // Echo: the business wrote; the customer is the recipient.
      const text = m.text?.trim();
      const files = attachments(m.attachments);
      if (!text && files.length === 0) return [];
      return [
        {
          kind: 'echo',
          channelExternalId: entryId ?? sender,
          externalUserId: recipient,
          externalChatId: recipient,
          externalMessageId: m.mid,
          ...(text ? { text } : {}),
          ...(files.length ? { attachments: files } : {}),
          timestamp,
        },
      ];
    }
    const text = m.text?.trim();
    const files = attachments(m.attachments);
    if (!text && files.length === 0 && !m.is_unsupported) return [];
    return [
      {
        kind: 'message',
        channelExternalId: entryId ?? recipient,
        externalUserId: sender,
        externalChatId: sender,
        externalMessageId: m.mid,
        ...(text
          ? { text }
          : m.is_unsupported && !files.length
            ? { text: '[Неподдерживаемое сообщение]' }
            : {}),
        ...(files.length ? { attachments: files } : {}),
        timestamp,
      },
    ];
  }

  if (item.postback) {
    const title = item.postback.title?.trim() || item.postback.payload?.trim();
    if (!title) return [];
    return [
      {
        kind: 'message',
        channelExternalId: entryId ?? recipient,
        externalUserId: sender,
        externalChatId: sender,
        // Postbacks may come without a mid; the timestamp keeps a repeated delivery idempotent.
        externalMessageId: item.postback.mid ?? `postback:${sender}:${timestamp}`,
        text: title,
        timestamp,
      },
    ];
  }

  // Receipts: the customer (sender) received or read the business's messages.
  const receipt = (
    status: 'delivered' | 'read',
    data: { mids?: string[]; mid?: string; watermark?: number },
  ): NormalizedEvent[] => {
    const base = {
      kind: 'status' as const,
      channelExternalId: entryId ?? recipient,
      externalUserId: sender,
      externalChatId: sender,
      status,
      timestamp,
    };
    const mids = data.mids?.length ? data.mids : data.mid ? [data.mid] : [];
    if (mids.length) return mids.map((mid) => ({ ...base, externalMessageId: mid }));
    if (typeof data.watermark === 'number') return [{ ...base, watermark: data.watermark }];
    return [];
  };
  if (item.delivery) return receipt('delivered', item.delivery);
  if (item.read) return receipt('read', item.read);
  return [];
}
