import { randomBytes } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type AuthSession } from '@javob/shared';
import { type Redis } from 'ioredis';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { REDIS } from '../src/redis/redis.module';

export const PASSWORD = 'Javob-test-2026';

export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ rawBody: true });
  configureApp(app);
  await app.init();
  // Rate-limit counters from earlier runs would block registrations from 127.0.0.1.
  const redis = app.get<Redis>(REDIS);
  const keys = await redis.keys('rl:*');
  if (keys.length) await redis.del(...keys);
  return app;
}

export function uniq(prefix = 'e2e'): string {
  return `${prefix}-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
}

export async function registerCompany(
  app: INestApplication,
  overrides: Partial<{ companyName: string; slug: string; name: string; email: string }> = {},
): Promise<AuthSession> {
  const slug = overrides.slug ?? uniq();
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/register')
    .send({
      companyName: overrides.companyName ?? `Компания ${slug}`,
      slug,
      name: overrides.name ?? 'Владелец',
      email: overrides.email ?? `${slug}@example.test`,
      password: PASSWORD,
    })
    .expect(201);
  return res.body as AuthSession;
}

/** Deletes test companies (cascades to all their rows). */
export async function deleteTenants(app: INestApplication, tenantIds: string[]): Promise<void> {
  const prisma = app.get(PrismaService);
  for (const id of tenantIds) {
    await prisma.withTenant(id, (tx) => tx.tenant.deleteMany({ where: { id } }));
  }
}

export const bearer = (session: { accessToken: string }) => ({
  Authorization: `Bearer ${session.accessToken}`,
});
