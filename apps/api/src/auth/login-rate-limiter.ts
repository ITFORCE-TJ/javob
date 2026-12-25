import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { type Redis } from 'ioredis';
import { REDIS } from '../redis/redis.module';

const WINDOW_SEC = 15 * 60;
/** Failed logins allowed per email+IP and per IP within the window. */
const LIMIT_PER_ACCOUNT = 10;
const LIMIT_PER_IP = 50;
/** Registrations allowed per IP per hour. */
const REGISTER_LIMIT = 10;

/** Fixed-window counters in Redis against password guessing and signup spam. */
@Injectable()
export class LoginRateLimiter {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  private keys(ip: string, email: string): [string, string] {
    return [`rl:login:acct:${ip}:${email}`, `rl:login:ip:${ip}`];
  }

  async assertLoginAllowed(ip: string, email: string): Promise<void> {
    const [acct, ipKey] = this.keys(ip, email);
    const [a, i] = await this.redis.mget(acct, ipKey);
    if (Number(a ?? 0) >= LIMIT_PER_ACCOUNT || Number(i ?? 0) >= LIMIT_PER_IP) {
      const ttl = Math.max(
        await this.redis.ttl(Number(a ?? 0) >= LIMIT_PER_ACCOUNT ? acct : ipKey),
        1,
      );
      throw tooMany(ttl);
    }
  }

  async recordLoginFailure(ip: string, email: string): Promise<void> {
    const multi = this.redis.multi();
    for (const key of this.keys(ip, email)) multi.incr(key).expire(key, WINDOW_SEC, 'NX');
    await multi.exec();
  }

  async clearLoginFailures(ip: string, email: string): Promise<void> {
    await this.redis.del(this.keys(ip, email)[0]);
  }

  async assertRegisterAllowed(ip: string): Promise<void> {
    const key = `rl:register:${ip}`;
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.expire(key, 3600);
    if (count > REGISTER_LIMIT) throw tooMany(Math.max(await this.redis.ttl(key), 1));
  }
}

function tooMany(retryAfterSec: number): HttpException {
  return new HttpException(
    {
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many attempts, try again later',
        details: { retryAfterSec },
      },
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}
