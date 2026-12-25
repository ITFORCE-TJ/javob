import { describe, expect, it, vi } from 'vitest';
import { ChannelSendError, type ChannelContext, RetryLaterError } from '../../channel-adapter';
import { type TelegramApi, TelegramApiError } from './telegram-api';
import { hashSecret, splitText, TelegramAdapter, TELEGRAM_SECRET_HEADER } from './telegram.adapter';

function setup(sharedToken?: string) {
  const call =
    vi.fn<(token: string, method: string, body: Record<string, unknown>) => Promise<unknown>>();
  const api = { call } as unknown as TelegramApi;
  const adapter = new TelegramAdapter(api, { TELEGRAM_SHARED_BOT_TOKEN: sharedToken });
  return { adapter, call };
}

const botChannel: ChannelContext = {
  id: 'ch-1',
  tenantId: 't-1',
  type: 'telegram',
  mode: 'bot',
  externalId: '123456',
  credentials: { botToken: '123456:own-token' },
};

describe('TelegramAdapter.verifyWebhook', () => {
  const { adapter } = setup();
  const hash = hashSecret('s3cret-value-for-tests');

  it('accepts the right secret header', () => {
    expect(
      adapter.verifyWebhook(
        { headers: { [TELEGRAM_SECRET_HEADER]: 's3cret-value-for-tests' } },
        hash,
      ),
    ).toBe(true);
  });

  it('rejects a wrong or missing header and a channel without a secret', () => {
    expect(adapter.verifyWebhook({ headers: { [TELEGRAM_SECRET_HEADER]: 'nope' } }, hash)).toBe(
      false,
    );
    expect(adapter.verifyWebhook({ headers: {} }, hash)).toBe(false);
    expect(
      adapter.verifyWebhook(
        { headers: { [TELEGRAM_SECRET_HEADER]: 's3cret-value-for-tests' } },
        null,
      ),
    ).toBe(false);
  });
});

describe('TelegramAdapter.send', () => {
  it('sends text with the channel bot token', async () => {
    const { adapter, call } = setup();
    call.mockResolvedValue({ message_id: 9 });
    await expect(
      adapter.send(botChannel, { externalChatId: '555', text: 'Здравствуйте' }),
    ).resolves.toEqual({ externalMessageId: '555:9' });
    expect(call).toHaveBeenCalledWith('123456:own-token', 'sendMessage', {
      chat_id: '555',
      text: 'Здравствуйте',
    });
  });

  it('business mode uses the shared token and business_connection_id', async () => {
    const { adapter, call } = setup('999:shared-token');
    call.mockResolvedValue({ message_id: 1 });
    await adapter.send(
      { ...botChannel, mode: 'business', externalId: 'bc-1', credentials: null },
      { externalChatId: '555', text: 'Да' },
    );
    expect(call).toHaveBeenCalledWith('999:shared-token', 'sendMessage', {
      chat_id: '555',
      business_connection_id: 'bc-1',
      text: 'Да',
    });
  });

  it('puts short text into the photo caption and sends documents by URL', async () => {
    const { adapter, call } = setup();
    call.mockResolvedValue({ message_id: 3 });
    await adapter.send(botChannel, {
      externalChatId: '555',
      text: 'Каталог',
      attachments: [
        { type: 'image', url: 'https://cdn.example.test/a.jpg' },
        { type: 'document', url: 'https://cdn.example.test/price.pdf' },
      ],
    });
    expect(call.mock.calls.map((c) => [c[1], c[2]])).toEqual([
      [
        'sendPhoto',
        { chat_id: '555', photo: 'https://cdn.example.test/a.jpg', caption: 'Каталог' },
      ],
      ['sendDocument', { chat_id: '555', document: 'https://cdn.example.test/price.pdf' }],
    ]);
  });

  it('maps 429 to RetryLaterError with retry_after', async () => {
    const { adapter, call } = setup();
    call.mockRejectedValue(new TelegramApiError(429, 'Too Many Requests: retry after 7', 7));
    await expect(adapter.send(botChannel, { externalChatId: '1', text: 'x' })).rejects.toEqual(
      new RetryLaterError(7000),
    );
  });

  it('maps permanent errors to ChannelSendError and leaves 5xx retryable', async () => {
    const { adapter, call } = setup();
    call.mockRejectedValueOnce(new TelegramApiError(403, 'Forbidden: bot was blocked by the user'));
    await expect(
      adapter.send(botChannel, { externalChatId: '1', text: 'x' }),
    ).rejects.toMatchObject({
      code: 'BLOCKED',
    });
    call.mockRejectedValueOnce(new TelegramApiError(401, 'Unauthorized'));
    await expect(
      adapter.send(botChannel, { externalChatId: '1', text: 'x' }),
    ).rejects.toBeInstanceOf(ChannelSendError);
    call.mockRejectedValueOnce(new TelegramApiError(502, 'Bad Gateway'));
    const error = await adapter
      .send(botChannel, { externalChatId: '1', text: 'x' })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TelegramApiError);
  });

  it('fails clearly without a token', async () => {
    const { adapter } = setup();
    await expect(
      adapter.send({ ...botChannel, credentials: null }, { externalChatId: '1', text: 'x' }),
    ).rejects.toMatchObject({ code: 'TOKEN_INVALID' });
  });
});

describe('splitText', () => {
  it('splits long text at line or word boundaries under the limit', () => {
    const text = `${'а'.repeat(30)}\n${'б'.repeat(30)} ${'в'.repeat(30)}`;
    const parts = splitText(text, 40);
    expect(parts.every((p) => p.length <= 40)).toBe(true);
    expect(parts.join('')).toBe(text.replace(/\s/g, ''));
  });
});
