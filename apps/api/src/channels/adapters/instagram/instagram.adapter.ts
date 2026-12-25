import { Inject, Injectable } from '@nestjs/common';
import { type NormalizedEvent, type OutboundMessage } from '@javob/shared';
import { ENV } from '../../../config/config.module';
import { type Env } from '../../../config/env';
import {
  type ChannelAdapter,
  type ChannelContext,
  type WebhookRequest,
} from '../../channel-adapter';
import { MetaGraphApi } from '../meta/graph-api';
import { credentialToken, sendMessaging } from '../meta/messaging-send';
import { verifyMetaSignature } from '../meta/meta-signature';
import { normalizeMessaging } from '../meta/messaging.normalize';

/** Instagram text: at most 1000 bytes of UTF-8 (about 500 Cyrillic characters). */
export const INSTAGRAM_TEXT_MAX_BYTES = 1000;

/**
 * Instagram Direct through Instagram Login (no Facebook page needed). channel.externalId = the
 * Instagram professional account id (entry.id of webhooks); credentials `{ accessToken }`, a
 * long-lived Instagram user token (60 days, refreshed by the maintenance queue).
 */
@Injectable()
export class InstagramAdapter implements ChannelAdapter {
  readonly type = 'instagram' as const;

  constructor(
    private readonly api: MetaGraphApi,
    @Inject(ENV)
    private readonly env: Pick<
      Env,
      'META_APP_SECRET' | 'INSTAGRAM_APP_SECRET' | 'META_APP_ID' | 'INSTAGRAM_APP_ID'
    >,
  ) {}

  verifyWebhook(req: WebhookRequest): boolean {
    return verifyMetaSignature(req, [this.env.INSTAGRAM_APP_SECRET, this.env.META_APP_SECRET]);
  }

  normalize(payload: unknown): NormalizedEvent[] {
    return normalizeMessaging(payload, {
      object: 'instagram',
      ownAppIds: [this.env.META_APP_ID, this.env.INSTAGRAM_APP_ID].filter((v): v is string => !!v),
    });
  }

  send(channel: ChannelContext, out: OutboundMessage): Promise<{ externalMessageId: string }> {
    return sendMessaging(
      this.api,
      'instagram',
      channel.externalId,
      credentialToken(channel.credentials),
      out,
      { maxBytes: INSTAGRAM_TEXT_MAX_BYTES },
    );
  }
}
