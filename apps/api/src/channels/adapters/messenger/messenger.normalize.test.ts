import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalizeMessaging } from '../meta/messaging.normalize';

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(join(__dirname, '__fixtures__', `${name}.json`), 'utf8'));

describe('normalizeMessaging (Messenger)', () => {
  const events = normalizeMessaging(fixture('messages'), {
    object: 'page',
    ownAppIds: ['1234567890123'],
  });

  it('customer message, echo from the page inbox; echo of our own app skipped', () => {
    expect(events[0]).toMatchObject({
      kind: 'message',
      channelExternalId: '110000000000042',
      externalChatId: '7200000000000501',
      externalMessageId: 'm_messenger_1',
    });
    expect(events[1]).toMatchObject({ kind: 'echo', externalMessageId: 'm_echo_from_page_inbox' });
    expect(events.some((e) => e.externalMessageId === 'm_echo_from_javob')).toBe(false);
  });

  it('delivery with mids -> one status per message; read -> watermark', () => {
    expect(events.filter((e) => e.kind === 'status' && e.status === 'delivered')).toEqual([
      expect.objectContaining({ externalMessageId: 'm_out_1', externalChatId: '7200000000000501' }),
      expect.objectContaining({ externalMessageId: 'm_out_2' }),
    ]);
    const read = events.find((e) => e.kind === 'status' && e.status === 'read');
    expect(read).toMatchObject({ watermark: 1766660803500 });
    expect(read?.externalMessageId).toBeUndefined();
  });

  it('a postback (button press) is a customer message with the button title', () => {
    expect(events.at(-1)).toMatchObject({
      kind: 'message',
      text: 'Связаться с оператором',
      externalMessageId: 'm_postback_1',
    });
  });
});
