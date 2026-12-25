import { Inject, Injectable } from '@nestjs/common';
import { type NormalizedEvent, type OutboundMessage } from '@javob/shared';
import { ENV } from '../../../config/config.module';
import { type Env } from '../../../config/env';
import {
  type ChannelAdapter,
  type ChannelContext,
  ChannelSendError,
  type WebhookRequest,
} from '../../channel-adapter';
import { MetaGraphApi } from '../meta/graph-api';
import { mapMetaSendError } from '../meta/meta-errors';
import { credentialToken } from '../meta/messaging-send';
import { verifyMetaSignature } from '../meta/meta-signature';
import { splitTextLimited } from '../meta/text-split';
import { normalizeWhatsApp } from './whatsapp.normalize';

/** WhatsApp text messages: up to 4096 characters; captions up to 1024. */
export const WHATSAPP_TEXT_LIMIT = 4096;
export const WHATSAPP_CAPTION_LIMIT = 1024;

/**
 * WhatsApp Business Cloud API. channel.externalId = phone_number_id; credentials
 * `{ accessToken, wabaId, pin }` (business token from Embedded Signup, 2-step PIN of the number).
 */
@Injectable()
export class WhatsAppAdapter implements ChannelAdapter {
  readonly type = 'whatsapp' as const;

  constructor(
    private readonly api: MetaGraphApi,
    @Inject(ENV) private readonly env: Pick<Env, 'META_APP_SECRET'>,
  ) {}

  verifyWebhook(req: WebhookRequest): boolean {
    return verifyMetaSignature(req, [this.env.META_APP_SECRET]);
  }

  normalize(payload: unknown): NormalizedEvent[] {
    return normalizeWhatsApp(payload);
  }

  async send(
    channel: ChannelContext,
    out: OutboundMessage,
  ): Promise<{ externalMessageId: string }> {
    const token = credentialToken(channel.credentials);
    const base = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: out.externalChatId,
    };
    const bodies: Record<string, unknown>[] = [];

    if (out.template) {
      const { name, language, params } = out.template;
      bodies.push({
        ...base,
        type: 'template',
        template: {
          name,
          language: { code: language },
          ...(params.length
            ? {
                components: [
                  { type: 'body', parameters: params.map((text) => ({ type: 'text', text })) },
                ],
              }
            : {}),
        },
      });
    } else {
      const text = out.text?.trim() ?? '';
      const files = out.attachments ?? [];
      const captionFits = text.length > 0 && text.length <= WHATSAPP_CAPTION_LIMIT;
      if (text && (files.length === 0 || !captionFits)) {
        for (const part of splitTextLimited(text, { maxChars: WHATSAPP_TEXT_LIMIT })) {
          bodies.push({ ...base, type: 'text', text: { body: part, preview_url: false } });
        }
      }
      files.forEach((file, index) => {
        const caption = index === 0 && captionFits && files.length > 0 ? { caption: text } : {};
        bodies.push(
          file.type === 'image'
            ? { ...base, type: 'image', image: { link: file.url, ...caption } }
            : {
                ...base,
                type: 'document',
                document: {
                  link: file.url,
                  ...caption,
                  ...(file.fileName ? { filename: file.fileName } : {}),
                },
              },
        );
      });
    }
    if (bodies.length === 0) throw new ChannelSendError('REJECTED', 'Nothing to send');

    let firstId: string | undefined;
    for (const body of bodies) {
      try {
        const res = await this.api.request<{ messages?: { id?: string }[] }>(
          'facebook',
          `${channel.externalId}/messages`,
          { method: 'POST', token, body },
        );
        const id = res.messages?.[0]?.id;
        if (!id) throw new Error('WhatsApp returned no message id');
        firstId ??= id;
      } catch (error) {
        throw mapMetaSendError(error);
      }
    }
    return { externalMessageId: firstId! };
  }
}
