import { Global, Module } from '@nestjs/common';
import { CHANNEL_ADAPTERS, type ChannelAdapter, type ChannelAdapters } from './channel-adapter';
import { InstagramAdapter } from './adapters/instagram/instagram.adapter';
import { MessengerAdapter } from './adapters/messenger/messenger.adapter';
import { MetaGraphApi } from './adapters/meta/graph-api';
import { TelegramApi } from './adapters/telegram/telegram-api';
import { TelegramAdapter } from './adapters/telegram/telegram.adapter';
import { WhatsAppAdapter } from './adapters/whatsapp/whatsapp.adapter';
import { ChannelCredentials } from './channel-credentials';

/**
 * Adapters and channel helpers shared by the API (webhooks, channels, conversations) and the
 * worker (ingest, outbound).
 */
@Global()
@Module({
  providers: [
    TelegramApi,
    MetaGraphApi,
    TelegramAdapter,
    WhatsAppAdapter,
    InstagramAdapter,
    MessengerAdapter,
    ChannelCredentials,
    {
      provide: CHANNEL_ADAPTERS,
      inject: [TelegramAdapter, WhatsAppAdapter, InstagramAdapter, MessengerAdapter],
      useFactory: (...adapters: ChannelAdapter[]): ChannelAdapters =>
        new Map(adapters.map((a) => [a.type, a])),
    },
  ],
  exports: [
    TelegramApi,
    MetaGraphApi,
    TelegramAdapter,
    WhatsAppAdapter,
    InstagramAdapter,
    MessengerAdapter,
    ChannelCredentials,
    CHANNEL_ADAPTERS,
  ],
})
export class ChannelsCoreModule {}
