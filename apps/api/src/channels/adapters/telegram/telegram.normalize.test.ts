import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalizeTelegramUpdate } from './telegram.normalize';

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(join(__dirname, '__fixtures__', `${name}.json`), 'utf8'));

describe('normalizeTelegramUpdate', () => {
  it('turns a private text message to a company bot into a customer message', () => {
    expect(normalizeTelegramUpdate(fixture('bot-text-message'))).toEqual([
      {
        kind: 'message',
        channelExternalId: '',
        externalUserId: '5550001',
        externalChatId: '5550001',
        externalMessageId: '5550001:42',
        text: 'Салом! Сколько стоит доставка?',
        profileName: 'Азиз Каримов',
        handle: '@aziz_test',
        timestamp: 1766664000000,
      },
    ]);
  });

  it('keeps the largest photo size and uses the caption as text', () => {
    const [event] = normalizeTelegramUpdate(fixture('bot-photo-message'));
    expect(event?.text).toBe('Вот такой диван');
    expect(event?.attachments).toEqual([
      { type: 'image', ref: 'photo-large-id', mime: 'image/jpeg' },
    ]);
  });

  it('ignores groups, unknown updates and garbage', () => {
    expect(normalizeTelegramUpdate(fixture('bot-group-message'))).toEqual([]);
    expect(normalizeTelegramUpdate({ update_id: 1, edited_message: {} })).toEqual([]);
    expect(normalizeTelegramUpdate(null)).toEqual([]);
    expect(normalizeTelegramUpdate('x')).toEqual([]);
    expect(normalizeTelegramUpdate({ message: { chat: { type: 'private' } } })).toEqual([]);
  });

  it('reads a Telegram Business connection', () => {
    expect(normalizeTelegramUpdate(fixture('business-connection'))).toEqual([
      {
        kind: 'connection',
        channelExternalId: 'bc-test-connection-1',
        externalUserId: '7770001',
        externalChatId: '7770001',
        connection: { enabled: true, canReply: true, ownerName: '@bahor_mebel' },
        timestamp: 1766664200000,
      },
    ]);
    const old = {
      business_connection: { id: 'x', user: { id: 1 }, is_enabled: true, can_reply: false },
    };
    expect(normalizeTelegramUpdate(old)[0]?.connection).toEqual({ enabled: true, canReply: false });
  });

  it('a business message from the customer is a message, from the owner an echo', () => {
    const [customer] = normalizeTelegramUpdate(fixture('business-message'));
    expect(customer).toMatchObject({
      kind: 'message',
      channelExternalId: 'bc-test-connection-1',
      externalChatId: '5550003',
      externalUserId: '5550003',
      externalMessageId: '5550003:1001',
      profileName: 'Нилуфар',
    });
    const [echo] = normalizeTelegramUpdate(fixture('business-echo'));
    expect(echo).toMatchObject({
      kind: 'echo',
      externalChatId: '5550003',
      externalUserId: '5550003',
      text: 'Да, в наличии',
    });
    expect(echo).not.toHaveProperty('profileName');
  });

  it('reads /start <token> only on the shared bot', () => {
    expect(normalizeTelegramUpdate(fixture('shared-start-link'), { sharedBot: true })).toEqual([
      {
        kind: 'link',
        channelExternalId: '',
        externalUserId: '7770001',
        externalChatId: '7770001',
        linkToken: 'AbCdEfGhIjKlMnOpQrStUvWxYz012345',
        timestamp: 1766664100000,
      },
    ]);
    // On a company's own bot the same text is just a customer message.
    expect(normalizeTelegramUpdate(fixture('shared-start-link'))[0]?.kind).toBe('message');
    // Other messages to the shared bot are ignored.
    expect(normalizeTelegramUpdate(fixture('bot-text-message'), { sharedBot: true })).toEqual([]);
  });
});
