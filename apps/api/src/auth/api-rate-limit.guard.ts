import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { type Redis } from 'ioredis';
import { type Response } from 'express';
import { apiError } from '../common/errors';
import { ENV } from '../config/config.module';
import { type Env } from '../config/env';
import { REDIS } from '../redis/redis.module';
import { type AuthedRequest } from './auth-context';

/**
 * Per-user limit on authenticated API calls (security checklist: "лимиты запросов на API").
 * Fixed one-minute windows in Redis. Runs after JwtAuthGuard; public routes (webhooks, login,
 * health) have their own protections and are not counted here. Redis down = allow (fail open).
 */
@Injectable()
export class ApiRateLimitGuard implements CanActivate {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Pick<Env, 'API_RATE_LIMIT_PER_MIN'>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const limit = this.env.API_RATE_LIMIT_PER_MIN;
    if (limit <= 0 || context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    if (!req.auth) return true;
    const minute = Math.floor(Date.now() / 60_000);
    const key = `rl:api:${req.auth.userId}:${minute}`;
    let count: number;
    try {
      const [[, value]] = (await this.redis.multi().incr(key).expire(key, 70).exec()) as [
        [Error | null, number],
      ];
      count = value;
    } catch {
      return true;
    }
    if (count > limit) {
      const retryAfter = 60 - Math.floor((Date.now() / 1000) % 60);
      context.switchToHttp().getResponse<Response>().setHeader('Retry-After', String(retryAfter));
      throw apiError(HttpStatus.TOO_MANY_REQUESTS, 'RATE_LIMITED', 'Too many requests, slow down', {
        retryAfterSec: retryAfter,
      });
    }
    return true;
  }
}
