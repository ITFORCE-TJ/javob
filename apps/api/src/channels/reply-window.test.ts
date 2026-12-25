import { describe, expect, it } from 'vitest';
import { replyWindow } from './reply-window';

describe('replyWindow', () => {
  const now = new Date('2026-12-25T12:00:00Z');
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);

  it('own Telegram bot can always reply', () => {
    expect(replyWindow({ type: 'telegram', mode: 'bot' }, null, now)).toEqual({
      canReply: true,
      closesAt: null,
      humanAgent: false,
      needsTemplate: false,
    });
  });

  it('Telegram Business replies only within 24 hours of the last customer message', () => {
    const open = replyWindow({ type: 'telegram', mode: 'business' }, hoursAgo(23), now);
    expect(open).toMatchObject({ canReply: true, closesAt: new Date('2026-12-25T13:00:00Z') });
    const closed = replyWindow({ type: 'telegram', mode: 'business' }, hoursAgo(25), now);
    expect(closed).toMatchObject({ canReply: false, needsTemplate: false });
  });

  it('WhatsApp: free reply for 24 hours, then only a template', () => {
    const wa = { type: 'whatsapp', mode: 'cloud' } as const;
    expect(replyWindow(wa, hoursAgo(2), now)).toMatchObject({
      canReply: true,
      needsTemplate: false,
    });
    expect(replyWindow(wa, hoursAgo(30), now)).toMatchObject({
      canReply: false,
      needsTemplate: true,
    });
    expect(replyWindow(wa, null, now)).toMatchObject({ canReply: false, needsTemplate: true });
  });

  it('Messenger and Instagram: operators get 7 days with the HUMAN_AGENT tag, the AI does not', () => {
    for (const type of ['messenger', 'instagram'] as const) {
      const ch = { type, mode: 'cloud' } as const;
      expect(replyWindow(ch, hoursAgo(5), now, 'ai')).toMatchObject({
        canReply: true,
        humanAgent: false,
      });
      expect(replyWindow(ch, hoursAgo(48), now, 'operator')).toEqual({
        canReply: true,
        closesAt: new Date(hoursAgo(48).getTime() + 7 * 24 * 3_600_000),
        humanAgent: true,
        needsTemplate: false,
      });
      expect(replyWindow(ch, hoursAgo(48), now, 'ai')).toMatchObject({ canReply: false });
      expect(replyWindow(ch, hoursAgo(24 * 8), now, 'operator')).toMatchObject({ canReply: false });
    }
  });
});
