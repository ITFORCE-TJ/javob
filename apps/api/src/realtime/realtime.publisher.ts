import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import { type WsEventName } from '@javob/shared';
import { type Redis } from 'ioredis';
import { REDIS } from '../redis/redis.module';

/** Redis pub/sub channel between the processes and the WebSocket gateway in the API. */
export const REALTIME_CHANNEL = 'javob:realtime';

export interface RealtimeEnvelope {
  tenantId: string;
  event: WsEventName;
  data: unknown;
}

/**
 * Sends an event to every signed-in user of one company. Works from the API and the worker: the
 * message goes through Redis and the API's gateway emits it to the room `tenant:<id>`.
 * Best effort: a lost event is repaired by the next list reload, so failures are only logged.
 */
@Injectable()
export class RealtimePublisher {
  private readonly logger = new Logger(RealtimePublisher.name);

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async publish(tenantId: string, event: WsEventName, data: unknown): Promise<void> {
    const envelope: RealtimeEnvelope = { tenantId, event, data };
    await this.redis.publish(REALTIME_CHANNEL, JSON.stringify(envelope)).catch((error: unknown) => {
      this.logger.warn(
        `Realtime publish failed: ${error instanceof Error ? error.message : error}`,
      );
    });
  }
}

@Global()
@Module({ providers: [RealtimePublisher], exports: [RealtimePublisher] })
export class RealtimePublisherModule {}
