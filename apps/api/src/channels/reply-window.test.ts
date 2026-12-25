import { describe, expect, it } from 'vitest';
import { replyWindow } from './reply-window';

describe('replyWindow', () => {
  const now = new Date('2026-12-25T12:00:00Z');

  it('own Telegram bot can always reply', () => {
    expect(replyWindow({ type: 'telegram', mode: 'bot' }, null, now)).toEqual({
      canReply: true,
      closesAt: null,
    });
  });

  it('Telegram Business replies only within 24 hours of the last customer message', () => {
    const open = replyWindow(
      { type: 'telegram', mode: 'business' },
      new Date('2026-12-24T13:00:00Z'),
      now,
    );
    expect(open).toEqual({ canReply: true, closesAt: new Date('2026-12-25T13:00:00Z') });
    const closed = replyWindow(
      { type: 'telegram', mode: 'business' },
      new Date('2026-12-24T11:00:00Z'),
      now,
    );
    expect(closed.canReply).toBe(false);
    expect(replyWindow({ type: 'whatsapp', mode: 'cloud' }, null, now).canReply).toBe(false);
  });
});
