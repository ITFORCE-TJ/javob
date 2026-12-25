import { type NormalizedAttachment, type NormalizedEvent } from '@javob/shared';

/**
 * WhatsApp Cloud API webhooks: `{ object: 'whatsapp_business_account', entry: [{ id: <WABA id>,
 * changes: [{ field, value }] }] }`. field `messages` carries incoming messages (value.messages),
 * profile names (value.contacts) and delivery statuses of our messages (value.statuses); the
 * channel is value.metadata.phone_number_id. field `message_template_status_update` reports the
 * review of a message template.
 */

interface WaMedia {
  id?: string;
  mime_type?: string;
  caption?: string;
  filename?: string;
}

interface WaMessage {
  from?: string;
  id?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  image?: WaMedia;
  video?: WaMedia;
  audio?: WaMedia;
  voice?: WaMedia;
  document?: WaMedia;
  sticker?: WaMedia;
  location?: { latitude?: number; longitude?: number; name?: string; address?: string };
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  contacts?: { name?: { formatted_name?: string } }[];
}

interface WaStatus {
  id?: string;
  status?: string;
  timestamp?: string;
  recipient_id?: string;
  errors?: { code?: number }[];
}

interface WaValue {
  metadata?: { phone_number_id?: string };
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  messages?: WaMessage[];
  statuses?: WaStatus[];
  // message_template_status_update
  event?: string;
  message_template_id?: number | string;
  reason?: string;
}

const MEDIA_TYPES: Record<string, NormalizedAttachment['type']> = {
  image: 'image',
  video: 'video',
  audio: 'audio',
  voice: 'audio',
  document: 'document',
  sticker: 'sticker',
};

const STATUSES: Record<string, 'sent' | 'delivered' | 'read' | 'failed'> = {
  sent: 'sent',
  delivered: 'delivered',
  read: 'read',
  failed: 'failed',
};

/** Meta's template review events -> our three states (paused/disabled templates cannot be sent). */
export function templateStatus(event: string): 'approved' | 'rejected' | 'pending' {
  switch (event.toUpperCase()) {
    case 'APPROVED':
    case 'FLAGGED':
    case 'REINSTATED':
      return 'approved';
    case 'PENDING':
    case 'IN_APPEAL':
      return 'pending';
    default:
      return 'rejected';
  }
}

/** WhatsApp status error codes worth a readable name; the rest stay WA_<code>. */
export function whatsappErrorCode(code: number): string {
  switch (code) {
    case 131047:
      return 'WINDOW_CLOSED';
    case 131026:
    case 131050:
      return 'BLOCKED';
    case 131049:
      return 'RATE_LIMITED';
    default:
      return `WA_${code}`;
  }
}

const seconds = (value: string | undefined): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n * 1000 : Date.now();
};

function messageContent(m: WaMessage): { text?: string; attachments?: NormalizedAttachment[] } {
  const type = m.type ?? '';
  if (type === 'text') return m.text?.body?.trim() ? { text: m.text.body.trim() } : {};
  const mediaType = MEDIA_TYPES[type];
  if (mediaType) {
    const media = m[type as 'image'];
    if (!media?.id) return {};
    const caption = media.caption?.trim();
    return {
      ...(caption ? { text: caption } : {}),
      attachments: [
        {
          type: mediaType,
          ref: media.id,
          ...(media.mime_type ? { mime: media.mime_type } : {}),
          ...(media.filename ? { fileName: media.filename } : {}),
        },
      ],
    };
  }
  if (type === 'location' && m.location) {
    const { latitude, longitude, name, address } = m.location;
    const place = [name, address].filter(Boolean).join(', ');
    return { text: `Геолокация: ${latitude}, ${longitude}${place ? ` (${place})` : ''}` };
  }
  if (type === 'button' && m.button?.text) return { text: m.button.text };
  if (type === 'interactive') {
    const title = m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title;
    return title ? { text: title } : {};
  }
  if (type === 'contacts') {
    const names = (m.contacts ?? []).map((c) => c.name?.formatted_name).filter(Boolean);
    return { text: `Контакт: ${names.join(', ') || 'без имени'}` };
  }
  if (type === 'reaction' || type === 'system' || type === 'ephemeral') return {};
  return { text: '[Неподдерживаемое сообщение]' };
}

export function normalizeWhatsApp(payload: unknown): NormalizedEvent[] {
  const body = payload as { object?: unknown; entry?: unknown } | null;
  if (!body || body.object !== 'whatsapp_business_account' || !Array.isArray(body.entry)) return [];
  const events: NormalizedEvent[] = [];

  for (const entry of body.entry as { id?: unknown; changes?: unknown }[]) {
    if (!entry || !Array.isArray(entry.changes)) continue;
    for (const change of entry.changes as { field?: string; value?: WaValue }[]) {
      const value = change?.value;
      if (!value) continue;

      if (change.field === 'message_template_status_update') {
        if (value.message_template_id === undefined || !value.event) continue;
        events.push({
          kind: 'template',
          channelExternalId: String(entry.id ?? ''),
          externalUserId: '',
          externalChatId: '',
          timestamp: Date.now(),
          template: {
            metaTemplateId: String(value.message_template_id),
            status: templateStatus(value.event),
            ...(value.reason && value.reason !== 'NONE' ? { reason: value.reason } : {}),
          },
        });
        continue;
      }
      if (change.field !== 'messages') continue;
      const phoneNumberId = value.metadata?.phone_number_id;
      if (!phoneNumberId) continue;
      const names = new Map(
        (value.contacts ?? [])
          .filter((c) => c.wa_id)
          .map((c) => [c.wa_id!, c.profile?.name?.trim()]),
      );

      for (const m of value.messages ?? []) {
        if (!m?.from || !m.id) continue;
        const content = messageContent(m);
        if (!content.text && !content.attachments?.length) continue;
        const profileName = names.get(m.from);
        events.push({
          kind: 'message',
          channelExternalId: phoneNumberId,
          externalUserId: m.from,
          externalChatId: m.from,
          externalMessageId: m.id,
          ...content,
          ...(profileName ? { profileName } : {}),
          timestamp: seconds(m.timestamp),
        });
      }

      for (const s of value.statuses ?? []) {
        const status = STATUSES[s?.status ?? ''];
        if (!status || !s.id || !s.recipient_id) continue;
        const code = s.errors?.[0]?.code;
        events.push({
          kind: 'status',
          channelExternalId: phoneNumberId,
          externalUserId: s.recipient_id,
          externalChatId: s.recipient_id,
          externalMessageId: s.id,
          status,
          ...(status === 'failed' && code !== undefined
            ? { errorCode: whatsappErrorCode(code) }
            : {}),
          timestamp: seconds(s.timestamp),
        });
      }
    }
  }
  return events;
}
