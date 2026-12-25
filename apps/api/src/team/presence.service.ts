import { Global, Inject, Injectable, Module } from '@nestjs/common';
import { type Redis } from 'ioredis';
import { REDIS } from '../redis/redis.module';

/** A user counts as online while this key exists; the WebSocket gateway refreshes it. */
export const PRESENCE_TTL_SEC = 90;
export const PRESENCE_REFRESH_MS = 30_000;
const presenceKey = (userId: string) => `presence:u:${userId}`;

/**
 * Who is online, kept in Redis (not in the database): a key per user with a short TTL that the
 * gateway refreshes for every open WebSocket. A crashed API simply lets the keys expire, so nobody
 * stays "online" forever and round robin never picks a person who closed the app.
 */
@Injectable()
export class PresenceService {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  /** Returns true when the user was offline before (came online now). */
  async touch(userId: string, tenantId: string): Promise<boolean> {
    const previous = await this.redis.set(
      presenceKey(userId),
      tenantId,
      'EX',
      PRESENCE_TTL_SEC,
      'GET',
    );
    return previous === null;
  }

  async clear(userId: string): Promise<void> {
    await this.redis.del(presenceKey(userId));
  }

  async onlineSet(userIds: string[]): Promise<Set<string>> {
    if (userIds.length === 0) return new Set();
    const values = await this.redis.mget(userIds.map(presenceKey));
    return new Set(userIds.filter((_, i) => values[i] !== null));
  }
}

@Global()
@Module({ providers: [PresenceService], exports: [PresenceService] })
export class PresenceModule {}
