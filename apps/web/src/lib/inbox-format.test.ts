import { describe, expect, it } from 'vitest';
import {
  initials,
  matchesFilter,
  previewText,
  previewTemplate,
  sendErrorText,
  sortConversations,
  timeLabel,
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
