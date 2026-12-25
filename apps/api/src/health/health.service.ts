import { Inject, Injectable } from '@nestjs/common';
import { type ComponentStatus, type HealthResponse } from '@javob/shared';
import { Redis } from 'ioredis';
import { ENV } from '../config/config.module';
import { type Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';

type Check = { status: ComponentStatus; latencyMs?: number; error?: string };

const CHECK_TIMEOUT_MS = 2_000;

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Liveness: the process is up. No dependencies are touched. */
  live(): HealthResponse {
    return this.base('ok');
  }

  /** Readiness: Postgres and Redis answer. Used by the load balancer and docker healthchecks. */
  async ready(): Promise<HealthResponse> {
    const [database, redis] = await Promise.all([
      this.check(async () => {
        await this.prisma.$queryRaw`SELECT 1`;
      }),
      this.check(async () => {
        const pong = await this.redis.ping();
        if (pong !== 'PONG') throw new Error(`unexpected reply ${pong}`);
      }),
    ]);
    const allUp = database.status === 'up' && redis.status === 'up';
    return { ...this.base(allUp ? 'ok' : 'error'), checks: { database, redis } };
  }

  private base(status: HealthResponse['status']): HealthResponse {
    return {
      status,
      service: 'javob-api',
      version: this.env.APP_VERSION,
      uptimeSec: Math.round(process.uptime()),
    };
  }

  private async check(probe: () => Promise<void>): Promise<Check> {
    const started = Date.now();
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        probe(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), CHECK_TIMEOUT_MS);
        }),
      ]);
      return { status: 'up', latencyMs: Date.now() - started };
    } catch (error) {
      // Only the message: connection strings must never reach the response.
      return { status: 'down', error: error instanceof Error ? error.message : 'unknown error' };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
