import { Global, Module } from '@nestjs/common';
import { CHANNEL_ADAPTERS, type ChannelAdapters } from './channel-adapter';
import { TelegramApi } from './adapters/telegram/telegram-api';
import { TelegramAdapter } from './adapters/telegram/telegram.adapter';
import { ChannelCredentials } from './channel-credentials';

/**
 * Adapters and channel helpers shared by the API (webhooks, channels, conversations) and the
 * worker (ingest, outbound). WhatsApp, Instagram and Messenger adapters join the map in week 4.
 */
@Global()
@Module({
  providers: [
    TelegramApi,
    TelegramAdapter,
    ChannelCredentials,
    {
      provide: CHANNEL_ADAPTERS,
      inject: [TelegramAdapter],
      useFactory: (telegram: TelegramAdapter): ChannelAdapters =>
        new Map([[telegram.type, telegram]]),
    },
  ],
  exports: [TelegramApi, TelegramAdapter, ChannelCredentials, CHANNEL_ADAPTERS],
})
export class ChannelsCoreModule {}
