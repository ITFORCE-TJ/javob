import { Global, Module } from '@nestjs/common';
import { WebhookEventsRepository } from './webhook-events.repository';

/** Pre-tenant access to channels and webhook_events, for the API receivers and the worker. */
@Global()
@Module({ providers: [WebhookEventsRepository], exports: [WebhookEventsRepository] })
export class WebhookEventsModule {}
