import { type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/common/uuid7';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, deleteTenants } from './helpers';

describe('Health and schema (e2e, needs Postgres + Redis)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('GET /health answers without touching dependencies', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', service: 'javob-api' });
  });

  it('GET /health/ready checks Postgres and Redis', async () => {
    const res = await request(app.getHttpServer()).get('/health/ready').expect(200);
    expect(res.body.checks.database.status).toBe('up');
    expect(res.body.checks.redis.status).toBe('up');
  });

  it('unknown REST routes return the standard error shape under /api/v1', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/nope').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('migrations created all 19 tables and the pgvector extension', async () => {
    const prisma = app.get(PrismaService);
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name <> '_prisma_migrations'`;
    expect(tables.map((t) => t.table_name).sort()).toEqual(
      [
        'ai_runs',
        'ai_settings',
        'audit_log',
        'channels',
        'contact_identities',
        'contacts',
        'conversation_notes',
        'conversations',
        'handoffs',
        'kb_chunks',
        'kb_documents',
        'messages',
        'refresh_tokens',
        'templates',
        'tenants',
        'usage_counters',
        'users',
        'wa_templates',
        'webhook_events',
      ].sort(),
    );
    const ext = await prisma.$queryRaw<{ extname: string }[]>`
      SELECT extname FROM pg_extension WHERE extname = 'vector'`;
    expect(ext).toHaveLength(1);
  });

  it('rows get time-ordered UUID v7 ids from Prisma', async () => {
    const prisma = app.get(PrismaService);
    const tenantId = uuidv7();
    try {
      const user = await prisma.withTenant(tenantId, async (tx) => {
        await tx.tenant.create({ data: { id: tenantId, name: 'E2E', slug: `e2e-${Date.now()}` } });
        return tx.user.create({
          data: { tenantId, email: 'v7@example.test', passwordHash: 'x', name: 'V7' },
        });
      });
      expect(user.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-/);
    } finally {
      await deleteTenants(app, [tenantId]);
    }
  });
});
