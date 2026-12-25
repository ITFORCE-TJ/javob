import { type NormalizedAttachment, type NormalizedEvent } from '@javob/shared';
import { type NormalizeContext } from '../../channel-adapter';

/** The parts of the Bot API types we read. Everything is optional: never trust the payload. */
interface TgUser {
  id?: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
}
interface TgChat {
  id?: number;
  type?: string;
}
interface TgFile {
  file_id?: string;
  mime_type?: string;
  file_name?: string;
}
interface TgMessage {
  message_id?: number;
  date?: number;
  chat?: TgChat;
  from?: TgUser;
  business_connection_id?: string;
  text?: string;
  caption?: string;
  photo?: TgFile[];
  document?: TgFile;
  video?: TgFile;
  video_note?: TgFile;
  animation?: TgFile;
  voice?: TgFile;
  audio?: TgFile;
  sticker?: TgFile & { emoji?: string };
  location?: { latitude?: number; longitude?: number };
  contact?: { first_name?: string; last_name?: string; phone_number?: string };
}
interface TgBusinessConnection {
  id?: string;
  user?: TgUser;
  date?: number;
  is_enabled?: boolean;
  /** Bot API 9.0+. */
  rights?: { can_reply?: boolean };
  /** Bot API 7.x (before `rights`). */
  can_reply?: boolean;
}
export interface TelegramUpdate {
  update_id?: number;
  message?: TgMessage;
  business_message?: TgMessage;
  business_connection?: TgBusinessConnection;
}

const START_WITH_TOKEN = /^\/start(?:@\w+)?\s+([A-Za-z0-9_-]{8,64})\s*$/;

function fullName(user: TgUser | undefined): string | undefined {
  const name = [user?.first_name, user?.last_name].filter(Boolean).join(' ').trim();
  return name || undefined;
}

function attachmentsOf(m: TgMessage): NormalizedAttachment[] {
  const out: NormalizedAttachment[] = [];
  const add = (type: NormalizedAttachment['type'], file: TgFile | undefined, mime?: string) => {
    if (!file?.file_id) return;
    out.push({
      type,
      ref: file.file_id,
      ...((file.mime_type ?? mime) ? { mime: file.mime_type ?? mime } : {}),
      ...(file.file_name ? { fileName: file.file_name } : {}),
    });
  };
  // Telegram sends several sizes of one photo, smallest first: keep the largest.
  add('image', m.photo?.at(-1), 'image/jpeg');
  add('document', m.document);
  add('video', m.video ?? m.video_note ?? m.animation);
  add('audio', m.voice ?? m.audio);
  add('sticker', m.sticker);
  return out;
}

function textOf(m: TgMessage): string | undefined {
  if (m.text) return m.text;
  if (m.caption) return m.caption;
  if (m.location?.latitude !== undefined && m.location.longitude !== undefined) {
    return `Геопозиция: ${m.location.latitude}, ${m.location.longitude}`;
  }
  if (m.contact) {
    const name = [m.contact.first_name, m.contact.last_name].filter(Boolean).join(' ');
    return `Контакт: ${[name, m.contact.phone_number].filter(Boolean).join(', ')}`;
  }
  if (m.sticker?.emoji) return m.sticker.emoji;
  return undefined;
}

/**
 * A message in a private chat. Telegram's message_id is unique only inside one chat, so the
 * external message id is `<chat id>:<message id>` (messages are deduplicated per channel).
 */
function messageEvent(
  m: TgMessage,
  channelExternalId: string,
  kind: 'message' | 'echo',
): NormalizedEvent | null {
  if (m.chat?.type !== 'private' || m.chat.id === undefined || m.message_id === undefined) {
    return null;
  }
  const chatId = String(m.chat.id);
  const text = textOf(m);
  const attachments = attachmentsOf(m);
  if (!text && attachments.length === 0) return null;
  return {
    kind,
    channelExternalId,
    // In a private chat the chat id is the customer's user id, also for echoes.
    externalUserId: chatId,
    externalChatId: chatId,
    externalMessageId: `${chatId}:${m.message_id}`,
    ...(text ? { text } : {}),
    ...(attachments.length ? { attachments } : {}),
    ...(kind === 'message' && fullName(m.from) ? { profileName: fullName(m.from) } : {}),
    ...(kind === 'message' && m.from?.username ? { handle: `@${m.from.username}` } : {}),
    timestamp: (m.date ?? Math.floor(Date.now() / 1000)) * 1000,
  };
}

/**
 * Telegram update -> normalized events.
 *
 * - `message` to a company's own bot: customer message. The channel is known from the webhook URL,
 *   so `channelExternalId` is empty.
 * - `message` to the shared bot with `/start <token>`: the owner links a company (kind `link`).
 * - `business_connection`: the owner connected, changed or removed the shared bot in Telegram
 *   Business settings (kind `connection`, channel external id = connection id).
 * - `business_message`: customer message (or the owner's own reply = `echo`) in a business chat.
 * Edits, deletions, groups and other update types are ignored for now.
 */
export function normalizeTelegramUpdate(
  payload: unknown,
  context: NormalizeContext = {},
): NormalizedEvent[] {
  if (typeof payload !== 'object' || payload === null) return [];
  const update = payload as TelegramUpdate;

  if (update.business_connection) {
    const c = update.business_connection;
    if (!c.id || c.user?.id === undefined) return [];
    const ownerName = c.user.username ? `@${c.user.username}` : fullName(c.user);
    return [
      {
        kind: 'connection',
        channelExternalId: c.id,
        externalUserId: String(c.user.id),
        externalChatId: String(c.user.id),
        connection: {
          enabled: c.is_enabled === true,
          canReply: (c.rights?.can_reply ?? c.can_reply) === true,
          ...(ownerName ? { ownerName } : {}),
        },
        timestamp: (c.date ?? Math.floor(Date.now() / 1000)) * 1000,
      },
    ];
  }

  if (update.business_message) {
    const m = update.business_message;
    if (!m.business_connection_id) return [];
    // The customer writes in their own private chat (from = chat); anything else in that chat was
    // written by the business account itself, from the Telegram app.
    const isEcho = m.from?.id !== undefined && m.from.id !== m.chat?.id;
    const event = messageEvent(m, m.business_connection_id, isEcho ? 'echo' : 'message');
    return event ? [event] : [];
  }

  if (update.message) {
    const m = update.message;
    if (m.from?.is_bot) return [];
    if (context.sharedBot) {
      const token = m.text ? START_WITH_TOKEN.exec(m.text)?.[1] : undefined;
      if (!token || m.chat?.type !== 'private' || m.from?.id === undefined) return [];
      return [
        {
          kind: 'link',
          channelExternalId: '',
          externalUserId: String(m.from.id),
          externalChatId: String(m.chat.id),
          linkToken: token,
          timestamp: (m.date ?? Math.floor(Date.now() / 1000)) * 1000,
        },
      ];
    }
    const event = messageEvent(m, '', 'message');
    return event ? [event] : [];
  }

  return [];
}
