import {
  type ChannelType,
  type ConversationFilter,
  type ConversationListItem,
  type ConversationMode,
  type ConversationNoteItem,
  type HandoffReason,
  type MessageItem,
} from '@javob/shared';

export const CHANNEL_COLORS: Record<ChannelType, string> = {
  telegram: '#2AABEE',
  whatsapp: '#25D366',
  instagram: '#E1306C',
  messenger: '#0866FF',
};

export const CHANNEL_NAMES: Record<ChannelType, string> = {
  telegram: 'Telegram',
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  messenger: 'Messenger',
};

export const FILTER_TABS: { value: ConversationFilter; label: string }[] = [
  { value: 'all', label: 'Все' },
  { value: 'ai', label: 'У AI' },
  { value: 'human', label: 'Оператор' },
  { value: 'queue', label: 'Очередь' },
  { value: 'mine', label: 'Мои' },
];

export const MODE_OPTIONS: { value: ConversationMode; label: string }[] = [
  { value: 'ai', label: 'AI' },
  { value: 'ai_draft', label: 'Черновик' },
  { value: 'human', label: 'Оператор' },
];

/** Emerald = AI handles it, amber = operator. */
export function modePill(mode: ConversationMode): { tone: 'ai' | 'operator'; label: string } {
  if (mode === 'human') return { tone: 'operator', label: 'Оператор' };
  return { tone: 'ai', label: mode === 'ai_draft' ? 'Черновик AI' : 'AI отвечает' };
}

export function contactName(c: Pick<ConversationListItem, 'contact'>): string {
  return c.contact.name ?? c.contact.profileName ?? c.contact.phone ?? 'Клиент';
}

export function initials(name: string): string {
  const parts = name.replace(/^@/, '').split(/\s+/).filter(Boolean);
  const letters =
    parts.length > 1 ? `${parts[0]![0]}${parts[1]![0]}` : (parts[0] ?? '?').slice(0, 2);
  return letters.toUpperCase();
}

/** "10:20" today, "вчера", or "24 дек." in the company's locale. */
export function timeLabel(iso: string | null, now = new Date(), timeZone?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  const day = (d: Date) => d.toLocaleDateString('ru-RU', { timeZone });
  if (day(date) === day(now)) {
    return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone });
  }
  const yesterday = new Date(now.getTime() - 24 * 3600 * 1000);
  if (day(date) === day(yesterday)) return 'вчера';
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone });
}

export function previewText(item: ConversationListItem): string {
  const last = item.lastMessage;
  if (!last) return 'Нет сообщений';
  const prefix = last.direction === 'out' ? (last.senderType === 'ai' ? 'AI: ' : 'Вы: ') : '';
  const body = last.text ?? (last.hasAttachments ? 'Вложение' : '');
  return `${prefix}${body}`;
}

/** Whether a conversation belongs to the list the operator is looking at. */
export function matchesFilter(
  item: Pick<ConversationListItem, 'status' | 'mode' | 'assigneeId'>,
  filter: ConversationFilter,
  myUserId: string,
): boolean {
  if (item.status === 'closed') return false;
  if (filter === 'ai') return item.mode === 'ai' || item.mode === 'ai_draft';
  if (filter === 'human') return item.mode === 'human';
  if (filter === 'mine') return item.assigneeId === myUserId;
  if (filter === 'queue') return item.mode === 'human' && item.assigneeId === null;
  return true;
}

/** Newest activity first, like the API orders the list. */
export function sortConversations<T extends Pick<ConversationListItem, 'id' | 'lastMessageAt'>>(
  items: T[],
): T[] {
  return [...items].sort((a, b) => {
    const diff = (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? '');
    return diff !== 0 ? diff : b.id.localeCompare(a.id);
  });
}

const SEND_ERRORS: Record<string, string> = {
  BLOCKED: 'клиент заблокировал канал или недоступен',
  CHAT_NOT_FOUND: 'чат не найден',
  TOKEN_INVALID: 'доступ к каналу истёк, подключите его заново',
  WINDOW_CLOSED: 'прошло больше 24 часов с последнего сообщения клиента',
  CHANNEL_DISCONNECTED: 'канал отключён',
  CHANNEL_UNSUPPORTED: 'канал не поддерживает такое сообщение',
  RATE_LIMITED: 'канал ограничил отправку, попробуйте позже',
  QUEUE_UNAVAILABLE: 'сервис отправки недоступен',
  REJECTED: 'канал отклонил сообщение',
  SEND_FAILED: 'канал не ответил, попробуйте ещё раз',
};

export function sendErrorText(code: string | null): string {
  return code ? (SEND_ERRORS[code] ?? 'не удалось отправить') : 'не удалось отправить';
}

/** Why the AI passed the conversation to a person, for the inbox banner. */
export const HANDOFF_REASON_LABELS: Record<HandoffReason, string> = {
  keyword: 'клиент попросил оператора',
  low_confidence: 'AI не уверен в ответе',
  no_knowledge: 'в базе знаний нет ответа',
  failures: 'AI не смог ответить два раза подряд',
  request: 'запрос клиента',
  error: 'ошибка AI',
  budget: 'дневной лимит расхода AI исчерпан',
};

/** WhatsApp template preview: {{n}} -> the operator's value, or the placeholder while it is empty. */
export function previewTemplate(body: string, params: readonly string[]): string {
  return body.replace(
    /\{\{\s*(\d+)\s*\}\}/g,
    (all, n: string) => params[Number(n) - 1]?.trim() || all,
  );
}

export type TimelineItem =
  | { kind: 'message'; id: string; createdAt: string; message: MessageItem }
  | { kind: 'note'; id: string; createdAt: string; note: ConversationNoteItem };

/** Messages and internal notes in one list, oldest first (notes are never sent to the customer). */
export function mergeTimeline(
  messages: readonly MessageItem[],
  notes: readonly ConversationNoteItem[],
): TimelineItem[] {
  const items: TimelineItem[] = [
    ...messages.map((message) => ({
      kind: 'message' as const,
      id: message.id,
      createdAt: message.createdAt,
      message,
    })),
    ...notes.map((note) => ({
      kind: 'note' as const,
      id: note.id,
      createdAt: note.createdAt,
      note,
    })),
  ];
  return items.sort((a, b) =>
    a.createdAt === b.createdAt ? a.id.localeCompare(b.id) : a.createdAt.localeCompare(b.createdAt),
  );
}

/** Notes may only be loaded from the oldest message on: older ones show with older messages. */
export function visibleNotes(
  notes: readonly ConversationNoteItem[],
  oldestMessageAt: string | null,
  hasOlder: boolean,
): ConversationNoteItem[] {
  if (!hasOlder || !oldestMessageAt) return [...notes];
  return notes.filter((n) => n.createdAt >= oldestMessageAt);
}

/** Who leads the conversation, for the list and the header. */
export function assigneeLabel(
  assigneeId: string | null,
  myUserId: string,
  names: ReadonlyMap<string, string>,
): string | null {
  if (!assigneeId) return null;
  if (assigneeId === myUserId) return 'вы';
  return names.get(assigneeId) ?? 'другой сотрудник';
}
