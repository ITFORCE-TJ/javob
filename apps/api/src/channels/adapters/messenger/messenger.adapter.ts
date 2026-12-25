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

/** Messenger text: at most 2000 characters per message. */
export const MESSENGER_TEXT_LIMIT = 2000;

/**
 * Facebook Messenger through a company's page. channel.externalId = page id; credentials
 * `{ pageToken }` (page access token from Facebook Login for Business; does not expire while the
 * user keeps the permissions).
 */
@Injectable()
export class MessengerAdapter implements ChannelAdapter {
  readonly type = 'messenger' as const;

  constructor(
    private readonly api: MetaGraphApi,
    @Inject(ENV) private readonly env: Pick<Env, 'META_APP_SECRET' | 'META_APP_ID'>,
  ) {}

  verifyWebhook(req: WebhookRequest): boolean {
    return verifyMetaSignature(req, [this.env.META_APP_SECRET]);
  }

  normalize(payload: unknown): NormalizedEvent[] {
    return normalizeMessaging(payload, {
      object: 'page',
      ownAppIds: this.env.META_APP_ID ? [this.env.META_APP_ID] : [],
    });
  }

  send(channel: ChannelContext, out: OutboundMessage): Promise<{ externalMessageId: string }> {
    return sendMessaging(
      this.api,
      'facebook',
      channel.externalId,
      credentialToken(channel.credentials, 'pageToken'),
      out,
      { maxChars: MESSENGER_TEXT_LIMIT },
    );
  }
}
