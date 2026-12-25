import { describe, expect, it, vi } from 'vitest';
import { ChannelSendError, type ChannelContext, RetryLaterError } from '../../channel-adapter';
import { InstagramAdapter } from '../instagram/instagram.adapter';
import { MessengerAdapter } from '../messenger/messenger.adapter';
import { WhatsAppAdapter } from '../whatsapp/whatsapp.adapter';
import { MetaApiError, type MetaGraphApi } from './graph-api';
import { mapMetaSendError } from './meta-errors';
import { signMetaBody, verifyMetaSignature } from './meta-signature';
import { splitTextLimited } from './text-split';

const SECRET = 'meta-app-secret-for-unit-tests';
const IG_SECRET = 'instagram-app-secret-for-tests';

describe('verifyMetaSignature', () => {
  const raw = Buffer.from('{"object":"page","entry":[{"id":"1"}]}');

  it('accepts HMAC-SHA256 of the raw body with any configured secret', () => {
    const headers = { 'x-hub-signature-256': signMetaBody(raw, SECRET) };
    expect(verifyMetaSignature({ headers, rawBody: raw }, [SECRET])).toBe(true);
    expect(verifyMetaSignature({ headers, rawBody: raw }, [IG_SECRET, SECRET])).toBe(true);
  });

  it('rejects a wrong secret, a missing header or body, and a re-serialized body', () => {
    const headers = { 'x-hub-signature-256': signMetaBody(raw, SECRET) };
    expect(verifyMetaSignature({ headers, rawBody: raw }, [IG_SECRET])).toBe(false);
    expect(verifyMetaSignature({ headers: {}, rawBody: raw }, [SECRET])).toBe(false);
    expect(verifyMetaSignature({ headers }, [SECRET])).toBe(false);
    expect(verifyMetaSignature({ headers, rawBody: raw }, [undefined])).toBe(false);
    const reserialized = Buffer.from(JSON.stringify(JSON.parse(raw.toString()), null, 1));
    expect(verifyMetaSignature({ headers, rawBody: reserialized }, [SECRET])).toBe(false);
    expect(
      verifyMetaSignature({ headers: { 'x-hub-signature-256': 'sha256=zz' }, rawBody: raw }, [
        SECRET,
      ]),
    ).toBe(false);
  });
});

describe('mapMetaSendError', () => {
  const err = (status: number, code?: number, subcode?: number) =>
    mapMetaSendError(new MetaApiError(status, code, subcode, 'x'));

  it('rate limits become a delayed retry', () => {
    expect(err(400, 130429)).toEqual(new RetryLaterError(2_000));
    expect(err(400, 613)).toBeInstanceOf(RetryLaterError);
    expect(err(429)).toBeInstanceOf(RetryLaterError);
  });

  it('window, blocked, token and other client errors are permanent', () => {
    expect((err(400, 131047) as ChannelSendError).code).toBe('WINDOW_CLOSED');
    expect((err(400, 1545041) as ChannelSendError).code).toBe('WINDOW_CLOSED');
    expect((err(400, 10, 2018278) as ChannelSendError).code).toBe('WINDOW_CLOSED');
    expect((err(400, 551) as ChannelSendError).code).toBe('BLOCKED');
    expect((err(401, 190) as ChannelSendError).code).toBe('TOKEN_INVALID');
    expect((err(400, 100, 2018001) as ChannelSendError).code).toBe('CHAT_NOT_FOUND');
    expect((err(400, 100) as ChannelSendError).code).toBe('REJECTED');
  });

  it('server and network errors stay plain (retried with backoff)', () => {
    expect(err(500, 2)).not.toBeInstanceOf(ChannelSendError);
    expect(err(0)).not.toBeInstanceOf(ChannelSendError);
  });
});

describe('splitTextLimited', () => {
  it('keeps Instagram parts within 1000 UTF-8 bytes and does not cut characters', () => {
    const text = 'Доставка по Душанбе бесплатно. '.repeat(60);
    const parts = splitTextLimited(text, { maxBytes: 1000 });
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(Buffer.byteLength(p, 'utf8')).toBeLessThanOrEqual(1000);
    expect(parts.join(' ').replace(/\s+/g, ' ')).toBe(text.trim().replace(/\s+/g, ' '));
    expect(splitTextLimited('коротко', { maxBytes: 1000 })).toEqual(['коротко']);
    const emoji = splitTextLimited('😀'.repeat(300), { maxBytes: 1000 });
    expect(emoji.every((p) => Buffer.byteLength(p) <= 1000 && !p.includes('\uFFFD'))).toBe(true);
  });
});

function graph() {
  const request =
    vi.fn<(host: string, path: string, req: Record<string, unknown>) => Promise<unknown>>();
  return { api: { request } as unknown as MetaGraphApi, request };
}

const channel = (
  type: ChannelContext['type'],
  credentials: Record<string, unknown>,
): ChannelContext => ({
  id: 'ch-1',
  tenantId: 't-1',
  type,
  mode: 'cloud',
  externalId: '106540352242922',
  credentials,
});

describe('WhatsAppAdapter.send', () => {
  const env = { META_APP_SECRET: SECRET };

  it('sends text to /<phone_number_id>/messages with the business token', async () => {
    const { api, request } = graph();
    request.mockResolvedValue({ messages: [{ id: 'wamid.out1' }] });
    const adapter = new WhatsAppAdapter(api, env);
    const res = await adapter.send(channel('whatsapp', { accessToken: 'tok' }), {
      externalChatId: '992900000111',
      text: 'Ассалому алейкум!',
    });
    expect(res).toEqual({ externalMessageId: 'wamid.out1' });
    expect(request).toHaveBeenCalledWith('facebook', '106540352242922/messages', {
      method: 'POST',
      token: 'tok',
      body: {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: '992900000111',
        type: 'text',
        text: { body: 'Ассалому алейкум!', preview_url: false },
      },
    });
  });

  it('sends a template with body parameters, and an image with a caption', async () => {
    const { api, request } = graph();
    request.mockResolvedValue({ messages: [{ id: 'wamid.t' }] });
    const adapter = new WhatsAppAdapter(api, env);
    await adapter.send(channel('whatsapp', { accessToken: 'tok' }), {
      externalChatId: '992900000111',
      template: { name: 'order_ready', language: 'ru', params: ['1234'] },
    });
    expect(request.mock.calls[0]![2].body).toMatchObject({
      type: 'template',
      template: {
        name: 'order_ready',
        language: { code: 'ru' },
        components: [{ type: 'body', parameters: [{ type: 'text', text: '1234' }] }],
      },
    });
    await adapter.send(channel('whatsapp', { accessToken: 'tok' }), {
      externalChatId: '992900000111',
      text: 'Фото',
      attachments: [{ type: 'image', url: 'https://files.example.test/1.jpg' }],
    });
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[1]![2].body).toMatchObject({
      type: 'image',
      image: { link: 'https://files.example.test/1.jpg', caption: 'Фото' },
    });
  });

  it('maps throughput errors to a delayed retry and a missing token to TOKEN_INVALID', async () => {
    const { api, request } = graph();
    request.mockRejectedValue(new MetaApiError(400, 130429, undefined, 'Rate limit hit'));
    const adapter = new WhatsAppAdapter(api, env);
    await expect(
      adapter.send(channel('whatsapp', { accessToken: 'tok' }), { externalChatId: '1', text: 'a' }),
    ).rejects.toBeInstanceOf(RetryLaterError);
    await expect(
      adapter.send(channel('whatsapp', {}), { externalChatId: '1', text: 'a' }),
    ).rejects.toThrow(ChannelSendError);
  });
});

describe('Instagram and Messenger send', () => {
  it('Instagram splits long text by bytes and uses graph.instagram.com', async () => {
    const { api, request } = graph();
    request.mockResolvedValue({ message_id: 'mid.1' });
    const adapter = new InstagramAdapter(api, {
      META_APP_SECRET: SECRET,
      INSTAGRAM_APP_SECRET: IG_SECRET,
    });
    await adapter.send(channel('instagram', { accessToken: 'ig-tok' }), {
      externalChatId: '531000000000777',
      text: 'Цена '.repeat(300),
    });
    expect(request.mock.calls.length).toBeGreaterThan(1);
    expect(request.mock.calls[0]![0]).toBe('instagram');
    expect(request.mock.calls[0]![2]).toMatchObject({
      token: 'ig-tok',
      body: { recipient: { id: '531000000000777' }, messaging_type: 'RESPONSE' },
    });
  });

  it('Messenger operator replies after 24 hours carry the HUMAN_AGENT tag', async () => {
    const { api, request } = graph();
    request.mockResolvedValue({ message_id: 'm_1' });
    const adapter = new MessengerAdapter(api, { META_APP_SECRET: SECRET });
    const res = await adapter.send(channel('messenger', { pageToken: 'page-tok' }), {
      externalChatId: '7200000000000501',
      text: 'Здравствуйте, это оператор',
      humanAgent: true,
    });
    expect(res.externalMessageId).toBe('m_1');
    expect(request.mock.calls[0]![2]).toMatchObject({
      token: 'page-tok',
      body: {
        messaging_type: 'MESSAGE_TAG',
        tag: 'HUMAN_AGENT',
        message: { text: 'Здравствуйте, это оператор' },
      },
    });
  });

  it('Instagram webhooks verify with the Instagram app secret too', () => {
    const { api } = graph();
    const adapter = new InstagramAdapter(api, {
      META_APP_SECRET: SECRET,
      INSTAGRAM_APP_SECRET: IG_SECRET,
    });
    const raw = Buffer.from('{"object":"instagram"}');
    expect(
      adapter.verifyWebhook({
        headers: { 'x-hub-signature-256': signMetaBody(raw, IG_SECRET) },
        rawBody: raw,
      }),
    ).toBe(true);
  });
});
