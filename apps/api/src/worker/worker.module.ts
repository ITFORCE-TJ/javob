import { Module } from '@nestjs/common';
import { AiProvidersModule } from '../ai/ai-providers.module';
import { AiReplyService } from '../ai/ai-reply.service';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { ChannelsCoreModule } from '../channels/channels-core.module';
import { MetaChannelsService } from '../channels/meta-channels.service';
import { ConfigModule } from '../config/config.module';
import { CryptoModule } from '../crypto/crypto.module';
import { IngestService } from '../ingest/ingest.service';
import { OutboundService } from '../outbound/outbound.service';
import { PrismaModule } from '../prisma/prisma.module';
import { QueuesModule } from '../queues/queues.module';
import { RealtimePublisherModule } from '../realtime/realtime.publisher';
import { RedisModule } from '../redis/redis.module';
import { WebhookEventsModule } from '../webhooks/webhook-events.module';
import { PresenceModule } from '../team/presence.service';
import { AssignmentModule } from '../team/team.module';
import { OpsModule } from '../ops/ops.module';
import { MaintenanceService } from './maintenance.service';

/** Providers of the worker process (no HTTP). The queue consumers are in processors.ts. */
@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    RedisModule,
    CryptoModule,
    QueuesModule,
    RealtimePublisherModule,
    ChannelsCoreModule,
    WebhookEventsModule,
    AiProvidersModule,
    PresenceModule,
    AssignmentModule,
    OpsModule,
  ],
  providers: [
    IngestService,
    OutboundService,
    MaintenanceService,
    AiReplyService,
    KnowledgeService,
    MetaChannelsService,
  ],
})
export class WorkerModule {}
