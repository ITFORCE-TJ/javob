import { type Redis } from 'ioredis';

/**
 * Telegram limits: about 1 message per second in one chat and about 30 per second per bot. We keep
 * 1/s per chat and 25/s per bot. `reserve` returns 0 when the send may go now (and books the slot)
 * or how many ms to wait.
 */
export class SendRateLimiter {
  constructor(
    private readonly redis: Redis,
    private readonly perChatMs = 1_000,
    private readonly perBotPerSecond = 25,
  ) {}

  async reserve(botKey: string, chatKey: string, now = Date.now()): Promise<number> {
    const chat = `rl:send:chat:${botKey}:${chatKey}`;
    const booked = await this.redis.set(chat, '1', 'PX', this.perChatMs, 'NX');
    if (booked !== 'OK') {
      const ttl = await this.redis.pttl(chat);
      return ttl > 0 ? ttl : this.perChatMs;
    }
    const second = Math.floor(now / 1000);
    const bot = `rl:send:bot:${botKey}:${second}`;
    const count = await this.redis.incr(bot);
    if (count === 1) await this.redis.expire(bot, 2);
    if (count > this.perBotPerSecond) {
      await this.redis.del(chat); // give the chat slot back: nothing was sent
      return 1000 - (now % 1000) + 10;
    }
    return 0;
  }
}
