import { Module } from '@nestjs/common';
import { AiModule } from './ai/ai.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { CompanyModule } from './company/company.module';
import { ContactsModule } from './contacts/contacts.module';
import { OpsHttpModule } from './ops/ops-http.module';
import { PresenceModule } from './team/presence.service';
import { AiProvidersModule } from './ai/ai-providers.module';
import { KnowledgeModule } from './knowledge/knowledge.module';
import { TemplatesModule } from './templates/templates.module';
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
 * its own module (worker.ts). See CLAUDE.md for the module map.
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
    AiProvidersModule,
    AiModule,
    KnowledgeModule,
    TemplatesModule,
    PresenceModule,
    ContactsModule,
    CompanyModule,
    AnalyticsModule,
    OpsHttpModule,
  ],
})
export class AppModule {}
