import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Health and schema (e2e, needs Postgres + Redis)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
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

  it('migrations created all 18 tables and the pgvector extension', async () => {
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

  it('a tenant row gets a time-ordered UUID v7 id', async () => {
    const prisma = app.get(PrismaService);
    const slug = `e2e-${Date.now()}`;
    const tenant = await prisma.tenant.create({ data: { name: 'E2E', slug } });
    try {
      expect(tenant.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-/);
    } finally {
      await prisma.tenant.delete({ where: { id: tenant.id } });
    }
  });
});
