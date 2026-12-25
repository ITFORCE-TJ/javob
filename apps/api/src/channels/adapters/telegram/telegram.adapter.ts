import { createHash, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type NormalizedEvent, type OutboundMessage } from '@javob/shared';
import { ENV } from '../../../config/config.module';
import { type Env } from '../../../config/env';
import {
  type ChannelAdapter,
  type ChannelContext,
  ChannelSendError,
  type NormalizeContext,
  RetryLaterError,
  type WebhookRequest,
} from '../../channel-adapter';
import { TelegramApi, TelegramApiError } from './telegram-api';
import { normalizeTelegramUpdate } from './telegram.normalize';

export const TELEGRAM_SECRET_HEADER = 'x-telegram-bot-api-secret-token';
/** Bot API limits: 4096 characters per message, 1024 per caption. */
export const TELEGRAM_TEXT_LIMIT = 4096;
export const TELEGRAM_CAPTION_LIMIT = 1024;

/** SHA-256 hex of a webhook secret: only this is stored (channels.webhook_secret_hash). */
export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

/** Splits long text at line or word boundaries into chunks Telegram accepts. */
export function splitText(text: string, limit = TELEGRAM_TEXT_LIMIT): string[] {
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > limit) {
    let cut = rest.lastIndexOf('\n', limit);
    if (cut < limit / 2) cut = rest.lastIndexOf(' ', limit);
    if (cut < limit / 2) cut = limit;
    chunks.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

/**
 * Telegram in two modes:
 * - `bot`: the company's own bot; token in channels.credentials ({ botToken }), webhook
 *   /webhooks/telegram/:channelId with a per-channel secret_token.
 * - `business`: the shared Javob bot connected to the owner's account via Telegram Business;
 *   replies go through the shared token with business_connection_id = channel.externalId.
 */
@Injectable()
export class TelegramAdapter implements ChannelAdapter {
  readonly type = 'telegram' as const;

  constructor(
    private readonly api: TelegramApi,
    @Inject(ENV) private readonly env: Pick<Env, 'TELEGRAM_SHARED_BOT_TOKEN'>,
  ) {}

  verifyWebhook(req: WebhookRequest, expectedSecretHash: string | null): boolean {
    const header = req.headers[TELEGRAM_SECRET_HEADER];
    const value = Array.isArray(header) ? header[0] : header;
    if (!value || !expectedSecretHash || !/^[0-9a-f]{64}$/.test(expectedSecretHash)) return false;
    return timingSafeEqual(
      Buffer.from(hashSecret(value), 'hex'),
      Buffer.from(expectedSecretHash, 'hex'),
    );
  }

  normalize(payload: unknown, context?: NormalizeContext): NormalizedEvent[] {
    return normalizeTelegramUpdate(payload, context);
  }

  tokenFor(channel: Pick<ChannelContext, 'mode' | 'credentials'>): string {
    if (channel.mode === 'business') {
      if (!this.env.TELEGRAM_SHARED_BOT_TOKEN) {
        throw new ChannelSendError('TOKEN_INVALID', 'Shared Telegram bot is not configured');
      }
      return this.env.TELEGRAM_SHARED_BOT_TOKEN;
    }
    const token = channel.credentials?.botToken;
    if (typeof token !== 'string' || !token) {
      throw new ChannelSendError('TOKEN_INVALID', 'Channel has no bot token');
    }
    return token;
  }

  async send(
    channel: ChannelContext,
    out: OutboundMessage,
  ): Promise<{ externalMessageId: string }> {
    const token = this.tokenFor(channel);
    const base: Record<string, unknown> = { chat_id: out.externalChatId };
    if (channel.mode === 'business') base.business_connection_id = channel.externalId;

    const text = out.text?.trim() ?? '';
    const files = out.attachments ?? [];
    const captionFits = text.length <= TELEGRAM_CAPTION_LIMIT;
    const calls: { method: string; body: Record<string, unknown> }[] = [];

    if (text && (files.length === 0 || !captionFits)) {
      for (const chunk of splitText(text)) {
        calls.push({ method: 'sendMessage', body: { ...base, text: chunk } });
      }
    }
    files.forEach((file, index) => {
      const caption = index === 0 && text && captionFits ? { caption: text } : {};
      calls.push(
        file.type === 'image'
          ? { method: 'sendPhoto', body: { ...base, photo: file.url, ...caption } }
          : { method: 'sendDocument', body: { ...base, document: file.url, ...caption } },
      );
    });
    if (calls.length === 0) throw new ChannelSendError('REJECTED', 'Nothing to send');

    // The first call's id identifies the message. If a later part fails, the error is thrown and
    // the outbound job decides; parts already sent are not repeated by a 429 retry of the same call.
    let firstId: string | undefined;
    for (const call of calls) {
      const result = await this.callSend(token, call.method, call.body);
      firstId ??= `${out.externalChatId}:${result.message_id}`;
    }
    return { externalMessageId: firstId! };
  }

  private async callSend(
    token: string,
    method: string,
    body: Record<string, unknown>,
  ): Promise<{ message_id: number }> {
    try {
      return await this.api.call<{ message_id: number }>(token, method, body);
    } catch (error) {
      throw mapSendError(error);
    }
  }
}

/** Bot API error -> retry later (429), permanent failure, or a plain error (retried with backoff). */
export function mapSendError(error: unknown): Error {
  if (!(error instanceof TelegramApiError))
    return error instanceof Error ? error : new Error(String(error));
  if (error.status === 429)
    return new RetryLaterError(Math.max(1, error.retryAfterSec ?? 1) * 1000);
  if (error.status === 401 || error.status === 404) {
    return new ChannelSendError('TOKEN_INVALID', error.description);
  }
  if (error.status === 403) return new ChannelSendError('BLOCKED', error.description);
  if (error.status === 400) {
    return /chat not found/i.test(error.description)
      ? new ChannelSendError('CHAT_NOT_FOUND', error.description)
      : new ChannelSendError('REJECTED', error.description);
  }
  return error;
}
