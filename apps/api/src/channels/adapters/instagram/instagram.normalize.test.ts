import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalizeMessaging } from '../meta/messaging.normalize';

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(join(__dirname, '__fixtures__', `${name}.json`), 'utf8'));

describe('normalizeMessaging (Instagram)', () => {
  const events = normalizeMessaging(fixture('messages'), { object: 'instagram' });

  it('keys everything by the Instagram account id of entry.id', () => {
    expect(events.every((e) => e.channelExternalId === '17841400000000001')).toBe(true);
  });

  it('customer text and images become messages; the business reply is an echo', () => {
    expect(events[0]).toEqual({
      kind: 'message',
      channelExternalId: '17841400000000001',
      externalUserId: '531000000000777',
      externalChatId: '531000000000777',
      externalMessageId: 'aWdfZAG1faXRlbToxOklHTWVzc2FnZAUlEOjE3ODQx',
      text: 'Салам! Есть в наличии?',
      timestamp: 1766660700000,
    });
    expect(events[1]).toMatchObject({
      kind: 'message',
      attachments: [{ type: 'image', ref: 'https://lookaside.example.test/ig/1.jpg' }],
    });
    expect(events[2]).toMatchObject({
      kind: 'echo',
      externalChatId: '531000000000777',
      externalUserId: '531000000000777',
      text: 'Да, есть',
    });
  });

  it('read receipts point at the message; deleted messages are skipped', () => {
    expect(events[3]).toMatchObject({
      kind: 'status',
      status: 'read',
      externalMessageId: 'aWdfZAG1faXRlbToxOklHTWVzc2FnZAUlEOjE3ODQz',
    });
    expect(events).toHaveLength(4);
  });

  it('ignores a Messenger payload', () => {
    expect(normalizeMessaging({ object: 'page', entry: [] }, { object: 'instagram' })).toEqual([]);
  });
});
