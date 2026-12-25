import { resolve } from 'node:path';
import { type INestApplication } from '@nestjs/common';
import {
  type KbDocumentItem,
  type PlanUsage,
  type TeamMember,
  type TemplateItem,
} from '@javob/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type ApiClient, loadPilotSpec, runOnboarding } from '../src/pilot/onboarding';
import { buildPilotReport, renderPilotReport } from '../src/pilot/report';
import { PrismaService } from '../src/prisma/prisma.service';
import { bearer, createTestApp, deleteTenants, registerCompany, uniq } from './helpers';

const EXAMPLE = resolve(__dirname, '../../../docs/pilot/company.example.json');

function supertestClient(app: INestApplication): ApiClient {
  const server = app.getHttpServer();
  return {
    async call<T>(method: string, path: string, body?: unknown, token?: string) {
      let req = request(server)[method.toLowerCase() as 'get' | 'post' | 'put' | 'patch'](path);
      if (token) req = req.set('Authorization', `Bearer ${token}`);
      const res = body === undefined ? await req : await req.send(body as object);
      return { status: res.status, body: res.body as T };
    },
    async upload<T>(
      path: string,
      file: { name: string; data: Buffer },
      fields: Record<string, string>,
      token: string,
    ) {
      let req = request(server).post(path).set('Authorization', `Bearer ${token}`);
      for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
      const res = await req.attach('file', file.data, file.name);
      return { status: res.status, body: res.body as T };
    },
  };
}

describe('pilot onboarding and daily report (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const tenants: string[] = [];

  beforeAll(async () => {
    // Knowledge uploads need an embeddings provider; the fake one never calls a paid API.
    process.env.EMBEDDINGS_PROVIDER = 'fake';
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await deleteTenants(app, tenants);
    await app.close();
    process.env.EMBEDDINGS_PROVIDER = 'off';
  });

  it('onboards a company from the example file, then reports only its own conversations', async () => {
    const { spec, baseDir } = await loadPilotSpec(EXAMPLE);
    const slug = uniq('pilot');
    spec.company.slug = slug;
    spec.owner.email = `${slug}@example.test`;
    spec.operators = spec.operators.map((o, i) => ({ ...o, email: `${slug}-${i}@example.test` }));

    const api = supertestClient(app);
    const result = await runOnboarding(spec, api, { baseDir });
    tenants.push(result.tenantId);
    expect(result.created).toEqual({ users: 2, templates: 2, documents: 2 });
    await prisma.withTenant(result.tenantId, (tx) =>
      tx.tenant.update({ where: { id: result.tenantId }, data: { plan: result.plan } }),
    );

    // The owner can sign in with the generated password and sees what was created.
    const owner = result.credentials.find((c) => c.role === 'owner')!;
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: owner.email, password: owner.password })
      .expect(200);
    const auth = bearer(login.body as { accessToken: string });
    const server = app.getHttpServer();
    const users = (await request(server).get('/api/v1/users').set(auth).expect(200))
      .body as TeamMember[];
    expect(users.map((u) => u.role).sort()).toEqual(['admin', 'operator', 'owner']);
    const templates = (await request(server).get('/api/v1/templates').set(auth).expect(200))
      .body as TemplateItem[];
    expect(templates.map((t) => t.title).sort()).toEqual(['Адрес и график', 'Доставка']);
    const docs = (await request(server).get('/api/v1/knowledge/documents').set(auth).expect(200))
      .body as KbDocumentItem[];
    expect(docs.find((d) => d.title === 'Прайс-лист')?.sourceType).toBe('file');
    const usage = (await request(server).get('/api/v1/company/usage').set(auth).expect(200))
      .body as PlanUsage;
    expect(usage.plan).toBe('pilot');
    expect(usage.limits.aiRepliesPerMonth).toBe(5000);
    const settings = (await request(server).get('/api/v1/ai/settings').set(auth).expect(200))
      .body as { defaultMode: string; handoffKeywords: string[] };
    expect(settings.defaultMode).toBe('ai_draft');
    expect(settings.handoffKeywords).toContain('возврат');

    // Running it again with the owner's password adds nothing and prints no passwords.
    const again = await runOnboarding(spec, api, {
      baseDir,
      existingOwnerPassword: owner.password,
    });
    expect(again.created).toEqual({ users: 0, templates: 0, documents: 0 });
    expect(again.credentials).toEqual([]);

    // A conversation with a handoff and a low-confidence AI answer, plus another company's handoff.
    const other = await registerCompany(app);
    tenants.push(other.tenant.id);
    const seed = async (tenantId: string, text: string) =>
      prisma.withTenant(tenantId, async (tx) => {
        const channel = await tx.channel.create({
          data: { tenantId, type: 'telegram', mode: 'bot', externalId: uniq('bot'), name: 'Бот' },
        });
        const contact = await tx.contact.create({ data: { tenantId, name: 'Клиент' } });
        const conversation = await tx.conversation.create({
          data: {
            tenantId,
            contactId: contact.id,
            channelId: channel.id,
            externalChatId: uniq('c'),
          },
        });
        const base = { tenantId, conversationId: conversation.id, channelId: channel.id };
        const t0 = Date.now() - 10 * 60_000;
        await tx.message.create({
          data: {
            ...base,
            direction: 'in',
            senderType: 'contact',
            text,
            deliveryStatus: 'delivered',
            createdAt: new Date(t0),
          },
        });
        await tx.message.create({
          data: {
            ...base,
            direction: 'out',
            senderType: 'ai',
            text: 'Доставка 2 дня.',
            deliveryStatus: 'sent',
            createdAt: new Date(t0 + 5000),
          },
        });
        await tx.aiRun.create({
          data: {
            tenantId,
            conversationId: conversation.id,
            model: 'fake',
            decision: 'reply',
            confidence: 0.71,
            reason: 'частичный ответ',
            createdAt: new Date(t0 + 5000),
          },
        });
        await tx.handoff.create({
          data: {
            tenantId,
            conversationId: conversation.id,
            reason: 'no_knowledge',
            createdAt: new Date(t0 + 60_000),
          },
        });
        // An outgoing message stuck in "pending" for 10 minutes counts as a lost message.
        await tx.message.create({
          data: {
            ...base,
            direction: 'out',
            senderType: 'operator',
            text: 'Секунду',
            deliveryStatus: 'pending',
            createdAt: new Date(t0 + 61_000),
          },
        });
        return conversation.id;
      });
    const ownConversation = await seed(result.tenantId, 'Есть рассрочка на холодильник?');
    await seed(other.tenant.id, 'Чужой секретный вопрос');

    const report = await buildPilotReport(prisma, result.tenantId, { days: 1 });
    expect(report.tenant.plan).toBe('pilot');
    expect(report.review.map((r) => r.kind)).toEqual(['low_confidence', 'handoff']);
    expect(report.review.every((r) => r.conversationId === ownConversation)).toBe(true);
    expect(report.reliability.outboundStuck).toBe(1);
    expect(report.criteria.find((c) => c.name === 'Потерянные сообщения')?.ok).toBe(false);

    const md = renderPilotReport(report);
    expect(md).toContain('Есть рассрочка на холодильник?');
    expect(md).toContain('нет ответа в базе знаний');
    expect(md).not.toContain('Чужой секретный вопрос');

    const hidden = renderPilotReport(
      await buildPilotReport(prisma, result.tenantId, { days: 1, includeText: false }),
    );
    expect(hidden).not.toContain('Есть рассрочка');
    expect(hidden).toContain('[текст скрыт]');
  });
});
