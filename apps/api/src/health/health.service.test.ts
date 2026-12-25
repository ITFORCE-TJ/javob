import { describe, expect, it, vi } from 'vitest';
import { type Env } from '../config/env';
import { type PrismaService } from '../prisma/prisma.service';
import { HealthService } from './health.service';

const env = { APP_VERSION: '1.2.3' } as Env;

function makeService(db: () => Promise<unknown>, ping: () => Promise<string>) {
  const prisma = { $queryRaw: vi.fn(db) } as unknown as PrismaService;
  const redis = { ping: vi.fn(ping) } as never;
  return new HealthService(prisma, redis, env);
}

describe('HealthService', () => {
  it('reports ok when Postgres and Redis answer', async () => {
    const service = makeService(
      async () => [{ '?column?': 1 }],
      async () => 'PONG',
    );
    const result = await service.ready();
    expect(result.status).toBe('ok');
    expect(result.version).toBe('1.2.3');
    expect(result.checks?.database?.status).toBe('up');
    expect(result.checks?.redis?.status).toBe('up');
  });

  it('reports error and the failing component when Redis is down', async () => {
    const service = makeService(
      async () => [],
      async () => {
        throw new Error('ECONNREFUSED');
      },
    );
    const result = await service.ready();
    expect(result.status).toBe('error');
    expect(result.checks?.redis).toEqual({ status: 'down', error: 'ECONNREFUSED' });
    expect(result.checks?.database?.status).toBe('up');
  });

  it('liveness never touches dependencies', () => {
    const service = makeService(
      () => Promise.reject(new Error('should not run')),
      () => Promise.reject(new Error('should not run')),
    );
    expect(service.live().status).toBe('ok');
  });
});
