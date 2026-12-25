import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalizeWhatsApp, templateStatus } from './whatsapp.normalize';

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(join(__dirname, '__fixtures__', `${name}.json`), 'utf8'));

describe('normalizeWhatsApp', () => {
  it('turns a text message into a customer message with the profile name', () => {
    expect(normalizeWhatsApp(fixture('text-message'))).toEqual([
      {
        kind: 'message',
        channelExternalId: '106540352242922',
        externalUserId: '992900000111',
        externalChatId: '992900000111',
        externalMessageId: 'wamid.HBgMOTkyOTAwMDAwMTExFQIAEhgUM0FBQ0I3MDA1RjFGMzE0QkE1NUMA',
        text: 'Здравствуйте! Сколько стоит доставка?',
        profileName: 'Фарида',
        timestamp: 1766660400000,
      },
    ]);
  });

  it('keeps media as attachments (caption as text), writes location as text, skips reactions', () => {
    const events = normalizeWhatsApp(fixture('media-and-location'));
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      kind: 'message',
      externalMessageId: 'wamid.image1',
      text: 'Вот такой диван',
      attachments: [{ type: 'image', ref: '1203949403', mime: 'image/jpeg' }],
    });
    expect(events[1]!.text).toBe('Геолокация: 38.5598, 68.787 (Магазин, Рудаки 10)');
  });

  it('turns delivery statuses into status events with readable error codes', () => {
    expect(normalizeWhatsApp(fixture('statuses'))).toEqual([
      expect.objectContaining({
        kind: 'status',
        externalMessageId: 'wamid.out1',
        status: 'delivered',
        externalChatId: '992900000111',
      }),
      expect.objectContaining({
        kind: 'status',
        externalMessageId: 'wamid.out2',
        status: 'failed',
        errorCode: 'WINDOW_CLOSED',
      }),
    ]);
  });

  it('reports template reviews', () => {
    expect(normalizeWhatsApp(fixture('template-status'))).toEqual([
      expect.objectContaining({
        kind: 'template',
        channelExternalId: '102290129340398',
        template: { metaTemplateId: '594425479261596', status: 'approved' },
      }),
    ]);
    expect(templateStatus('PAUSED')).toBe('rejected');
    expect(templateStatus('pending')).toBe('pending');
  });

  it('ignores other objects and broken payloads', () => {
    expect(normalizeWhatsApp({ object: 'page', entry: [] })).toEqual([]);
    expect(normalizeWhatsApp(null)).toEqual([]);
    expect(
      normalizeWhatsApp({ object: 'whatsapp_business_account', entry: [{ changes: [{}] }] }),
    ).toEqual([]);
  });
});
