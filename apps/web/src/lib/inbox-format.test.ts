import { type MessageItem } from '@javob/shared';
import { describe, expect, it } from 'vitest';
import {
  assigneeLabel,
  initials,
  mergeTimeline,
  matchesFilter,
  previewText,
  previewTemplate,
  sendErrorText,
  sortConversations,
  timeLabel,
  visibleNotes,
} from './inbox-format';

describe('inbox-format', () => {
  it('initials', () => {
    expect(initials('Мадина Каримова')).toBe('МК');
    expect(initials('@aziz')).toBe('AZ');
    expect(initials('')).toBe('?');
  });

  it('matchesFilter keeps the list consistent with the API filters', () => {
    const item = { status: 'open' as const, mode: 'human' as const, assigneeId: 'u1' };
    expect(matchesFilter(item, 'all', 'u1')).toBe(true);
    expect(matchesFilter(item, 'human', 'u1')).toBe(true);
    expect(matchesFilter(item, 'ai', 'u1')).toBe(false);
    expect(matchesFilter(item, 'mine', 'u2')).toBe(false);
    expect(matchesFilter({ ...item, status: 'closed' }, 'all', 'u1')).toBe(false);
    expect(matchesFilter({ ...item, mode: 'ai_draft' }, 'ai', 'u1')).toBe(true);
    expect(matchesFilter(item, 'queue', 'u1')).toBe(false);
    expect(matchesFilter({ ...item, assigneeId: null }, 'queue', 'u1')).toBe(true);
    expect(matchesFilter({ ...item, assigneeId: null, mode: 'ai' }, 'queue', 'u1')).toBe(false);
  });

  it('sorts by last activity, newest first', () => {
    const sorted = sortConversations([
      { id: 'a', lastMessageAt: '2026-12-25T09:00:00Z' },
      { id: 'b', lastMessageAt: '2026-12-25T10:00:00Z' },
      { id: 'c', lastMessageAt: null },
    ]);
    expect(sorted.map((x) => x.id)).toEqual(['b', 'a', 'c']);
  });

  it('timeLabel shows time today and a date before', () => {
    const now = new Date('2026-12-25T12:00:00Z');
    expect(timeLabel('2026-12-25T10:20:00Z', now, 'UTC')).toBe('10:20');
    expect(timeLabel('2026-12-24T10:20:00Z', now, 'UTC')).toBe('вчера');
    expect(timeLabel(null, now)).toBe('');
  });

  it('previewText marks operator replies and attachments', () => {
    const base = {
      id: '1',
      status: 'open' as const,
      mode: 'human' as const,
      unreadCount: 0,
      lastMessageAt: null,
      assigneeId: null,
      tags: [],
      contact: { id: 'c', name: 'A', phone: null, profileName: null },
      channel: { id: 'ch', type: 'telegram' as const, name: 'bot' },
    };
    expect(
      previewText({
        ...base,
        lastMessage: {
          text: 'Ок',
          direction: 'out',
          senderType: 'operator',
          hasAttachments: false,
        },
      }),
    ).toBe('Вы: Ок');
    expect(
      previewText({
        ...base,
        lastMessage: { text: null, direction: 'in', senderType: 'contact', hasAttachments: true },
      }),
    ).toBe('Вложение');
    expect(previewText({ ...base, lastMessage: null })).toBe('Нет сообщений');
  });

  it('sendErrorText explains known codes', () => {
    expect(sendErrorText('BLOCKED')).toBe('клиент заблокировал канал или недоступен');
    expect(sendErrorText('X')).toBe('не удалось отправить');
  });

  it('previewTemplate fills {{n}} and keeps empty ones visible', () => {
    expect(previewTemplate('Заказ {{1}} готов до {{2}}', ['1234', ''])).toBe(
      'Заказ 1234 готов до {{2}}',
    );
  });
});

describe('timeline', () => {
  const message = (id: string, createdAt: string): MessageItem => ({
    id,
    conversationId: 'c',
    direction: 'in',
    senderType: 'contact',
    senderUserId: null,
    text: id,
    attachments: [],
    deliveryStatus: 'delivered',
    errorCode: null,
    isDraft: false,
    template: null,
    createdAt,
  });
  const note = (id: string, createdAt: string) => ({
    id,
    conversationId: 'c',
    authorId: 'u',
    authorName: 'Ана',
    text: id,
    createdAt,
  });

  it('mergeTimeline puts notes among messages by time', () => {
    const items = mergeTimeline(
      [message('m1', '2026-12-25T10:00:00Z'), message('m2', '2026-12-25T10:05:00Z')],
      [note('n1', '2026-12-25T10:02:00Z')],
    );
    expect(items.map((i) => i.id)).toEqual(['m1', 'n1', 'm2']);
    expect(items[1]!.kind).toBe('note');
  });

  it('visibleNotes hides notes older than the loaded messages', () => {
    const notes = [note('old', '2026-12-20T00:00:00Z'), note('new', '2026-12-25T10:02:00Z')];
    expect(visibleNotes(notes, '2026-12-25T10:00:00Z', true).map((n) => n.id)).toEqual(['new']);
    expect(visibleNotes(notes, '2026-12-25T10:00:00Z', false)).toHaveLength(2);
  });

  it('assigneeLabel', () => {
    const names = new Map([['u2', 'Фарход']]);
    expect(assigneeLabel(null, 'u1', names)).toBeNull();
    expect(assigneeLabel('u1', 'u1', names)).toBe('вы');
    expect(assigneeLabel('u2', 'u1', names)).toBe('Фарход');
    expect(assigneeLabel('u3', 'u1', names)).toBe('другой сотрудник');
  });
});
