import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { ChannelsCoreModule } from './channels/channels-core.module';
import { ChannelsModule } from './channels/channels.module';
import { ConversationsModule } from './conversations/conversations.module';
import { ConfigModule } from './config/config.module';
import { CryptoModule } from './crypto/crypto.module';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { QueuesModule } from './queues/queues.module';
import { RealtimeModule } from './realtime/realtime.module';
import { RealtimePublisherModule } from './realtime/realtime.publisher';
import { RedisModule } from './redis/redis.module';
import { UsersModule } from './users/users.module';
import { WebhookEventsModule } from './webhooks/webhook-events.module';
import { WebhooksModule } from './webhooks/webhooks.module';

/**
 * Root module of the HTTP process: REST /api/v1, webhooks, WebSocket /ws. The worker process has
 * its own module (worker.ts). AI and knowledge modules land in week 3; see CLAUDE.md for the map.
 */
@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    RedisModule,
    CryptoModule,
    HealthModule,
    AuthModule,
    UsersModule,
    QueuesModule,
    RealtimePublisherModule,
    ChannelsCoreModule,
    WebhookEventsModule,
    WebhooksModule,
    ChannelsModule,
    ConversationsModule,
    RealtimeModule,
  ],
})
export class AppModule {}
