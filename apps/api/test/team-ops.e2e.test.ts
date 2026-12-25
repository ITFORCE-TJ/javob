import { type INestApplication } from '@nestjs/common';
import {
  type AnalyticsSummary,
  type AuthSession,
  type ContactDetail,
  type TeamMember,
} from '@javob/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service';
import { AssignmentService } from '../src/team/assignment.service';
import { PresenceService } from '../src/team/presence.service';
import { bearer, createTestApp, deleteTenants, PASSWORD, registerCompany, uniq } from './helpers';

/**
 * Week 5: assignment and visibility, round robin, internal notes, customer cards (tags, merge,
 * deletion, export), plan limits, analytics, metrics and the per-user API limit.
 */
describe('Team, contacts, analytics and operations (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: AuthSession;
  let op1: AuthSession;
  let op2: AuthSession;
  let channelId: string;
  const http = () => request(app.getHttpServer());

  async function addUser(role: 'admin' | 'operator', name: string): Promise<AuthSession> {
    const email = `${uniq('u')}@example.test`;
    await http()
      .post('/api/v1/users')
      .set(bearer(owner))
      .send({ name, email, role, password: PASSWORD })
      .expect(201);
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD, company: owner.tenant.slug })
      .expect(200);
    return res.body as AuthSession;
  }

  /** A conversation with one customer message, seeded directly. */
  async function seedConversation(
    over: Partial<{
      mode: 'ai' | 'ai_draft' | 'human';
      assigneeId: string | null;
      phone: string;
      name: string;
      createdAt: Date;
    }> = {},
  ): Promise<{ conversationId: string; contactId: string }> {
    const t = owner.tenant.id;
    return prisma.withTenant(t, async (tx) => {
      const contact = await tx.contact.create({
        data: { tenantId: t, name: over.name ?? 'Клиент', phone: over.phone ?? null },
      });
      await tx.contactIdentity.create({
        data: { tenantId: t, contactId: contact.id, channelId, externalUserId: uniq('tg') },
      });
      const at = over.createdAt ?? new Date();
      const conversation = await tx.conversation.create({
        data: {
          tenantId: t,
          contactId: contact.id,
          channelId,
          externalChatId: uniq('chat'),
          mode: over.mode ?? 'human',
          assigneeId: over.assigneeId ?? null,
          lastCustomerMsgAt: at,
          lastMessageAt: at,
          createdAt: at,
        },
      });
      await tx.message.create({
        data: {
          tenantId: t,
          conversationId: conversation.id,
          channelId,
          direction: 'in',
          senderType: 'contact',
          text: 'Есть ли рассрочка?',
          deliveryStatus: 'delivered',
          createdAt: at,
        },
      });
      return { conversationId: conversation.id, contactId: contact.id };
    });
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    owner = await registerCompany(app);
    op1 = await addUser('operator', 'Оператор Один');
    op2 = await addUser('operator', 'Оператор Два');
    channelId = await prisma.withTenant(owner.tenant.id, async (tx) => {
      const ch = await tx.channel.create({
        data: {
          tenantId: owner.tenant.id,
          type: 'telegram',
          mode: 'bot',
          externalId: uniq('bot'),
          name: 'Бот',
        },
      });
      return ch.id;
    });
  });

  afterAll(async () => {
    const presence = app?.get(PresenceService);
    for (const s of [owner, op1, op2]) if (s) await presence?.clear(s.user.id);
    if (owner) await deleteTenants(app, [owner.tenant.id]);
    await app?.close();
  });

  describe('assignment and visibility', () => {
    it("operators see their own and unassigned conversations, never a colleague's", async () => {
      const mine = await seedConversation({ assigneeId: op1.user.id });
      const theirs = await seedConversation({ assigneeId: op2.user.id });
      const queued = await seedConversation({});
      const list = await http().get('/api/v1/conversations').set(bearer(op1)).expect(200);
      const ids = (list.body.items as { id: string }[]).map((c) => c.id);
      expect(ids).toEqual(expect.arrayContaining([mine.conversationId, queued.conversationId]));
      expect(ids).not.toContain(theirs.conversationId);
      await http()
        .get(`/api/v1/conversations/${theirs.conversationId}`)
        .set(bearer(op1))
        .expect(404);
      const queue = await http()
        .get('/api/v1/conversations?filter=queue')
        .set(bearer(op1))
        .expect(200);
      expect((queue.body.items as { id: string }[]).map((c) => c.id)).toContain(
        queued.conversationId,
      );
      expect((queue.body.items as { id: string }[]).map((c) => c.id)).not.toContain(
        mine.conversationId,
      );
      // The owner sees everything.
      const all = await http().get('/api/v1/conversations').set(bearer(owner)).expect(200);
      expect((all.body.items as { id: string }[]).map((c) => c.id)).toContain(
        theirs.conversationId,
      );
    });

    it('nobody replies to a conversation someone else has; managers reassign it', async () => {
      const { conversationId } = await seedConversation({ assigneeId: op2.user.id });
      const res = await http()
        .post(`/api/v1/conversations/${conversationId}/messages`)
        .set(bearer(owner))
        .send({ text: 'Здравствуйте' })
        .expect(409);
      expect(res.body.error.code).toBe('ASSIGNED_TO_OTHER');
      // An operator may not give conversations to others...
      await http()
        .patch(`/api/v1/conversations/${conversationId}`)
        .set(bearer(op1))
        .send({ assignee: op1.user.id })
        .expect(404); // op1 cannot even see op2's conversation
      const queued = await seedConversation({});
      await http()
        .patch(`/api/v1/conversations/${queued.conversationId}`)
        .set(bearer(op1))
        .send({ assignee: op2.user.id })
        .expect(403);
      // ...the owner can, and tags travel with the conversation.
      const moved = await http()
        .patch(`/api/v1/conversations/${conversationId}`)
        .set(bearer(owner))
        .send({ assignee: op1.user.id, tags: [' VIP ', 'vip', 'опт'] })
        .expect(200);
      expect(moved.body.assigneeId).toBe(op1.user.id);
      expect(moved.body.tags).toEqual(['VIP', 'опт']);
      const tagged = await http().get('/api/v1/conversations?tag=VIP').set(bearer(op1)).expect(200);
      expect((tagged.body.items as { id: string }[]).map((c) => c.id)).toEqual([conversationId]);
    });

    it('round robin gives waiting conversations to available operators online, fewest open first', async () => {
      const presence = app.get(PresenceService);
      const assignment = app.get(AssignmentService);
      // Manual mode: nothing happens.
      const first = await seedConversation({});
      expect(await assignment.autoAssign(owner.tenant.id, first.conversationId)).toBeNull();

      await http()
        .patch('/api/v1/company/team-settings')
        .set(bearer(owner))
        .send({ assignmentMode: 'round_robin', maxOpenPerOperator: 50 })
        .expect(200);
      // Nobody online: stays in the queue.
      const waiting = await seedConversation({});
      expect(await assignment.autoAssign(owner.tenant.id, waiting.conversationId)).toBeNull();

      await presence.touch(op1.user.id, owner.tenant.id);
      await presence.touch(op2.user.id, owner.tenant.id);
      // The owner is online too but paused automatic assignment.
      await presence.touch(owner.user.id, owner.tenant.id);
      await http()
        .patch(`/api/v1/users/${owner.user.id}`)
        .set(bearer(owner))
        .send({ isAvailable: false })
        .expect(200);

      const open = async (userId: string) =>
        prisma.withTenant(owner.tenant.id, (tx) =>
          tx.conversation.count({
            where: { tenantId: owner.tenant.id, assigneeId: userId, status: { not: 'closed' } },
          }),
        );
      const before1 = await open(op1.user.id);
      const before2 = await open(op2.user.id);
      const expected = before1 <= before2 ? op1.user.id : op2.user.id;
      const next = await seedConversation({});
      expect(await assignment.autoAssign(owner.tenant.id, next.conversationId)).toBe(expected);

      // The sweep hands out everything still waiting, never to the paused owner.
      await assignment.sweep();
      const left = await prisma.withTenant(owner.tenant.id, (tx) =>
        tx.conversation.count({
          where: { tenantId: owner.tenant.id, mode: 'human', assigneeId: null },
        }),
      );
      expect(left).toBe(0);
      expect(await open(owner.user.id)).toBe(0);
      const team = await http().get('/api/v1/users').set(bearer(owner)).expect(200);
      const op1Row = (team.body as TeamMember[]).find((m) => m.id === op1.user.id)!;
      expect(op1Row.isOnline).toBe(true);
      expect(op1Row.openAssigned).toBeGreaterThan(0);
      expect((team.body as TeamMember[]).find((m) => m.id === owner.user.id)!.isAvailable).toBe(
        false,
      );
      await http()
        .patch('/api/v1/company/team-settings')
        .set(bearer(owner))
        .send({ assignmentMode: 'manual' })
        .expect(200);
      // Operators cannot change team settings.
      await http()
        .patch('/api/v1/company/team-settings')
        .set(bearer(op1))
        .send({ assignmentMode: 'manual' })
        .expect(403);
    });
  });

  describe('internal notes', () => {
    it('staff add notes; only the author or a manager deletes one', async () => {
      const { conversationId } = await seedConversation({});
      const note = await http()
        .post(`/api/v1/conversations/${conversationId}/notes`)
        .set(bearer(op1))
        .send({ text: '  Клиент просил перезвонить после 18:00 ' })
        .expect(201);
      expect(note.body).toMatchObject({
        text: 'Клиент просил перезвонить после 18:00',
        authorName: 'Оператор Один',
      });
      await http()
        .delete(`/api/v1/conversations/${conversationId}/notes/${note.body.id}`)
        .set(bearer(op2))
        .expect(403);
      const list = await http()
        .get(`/api/v1/conversations/${conversationId}/notes`)
        .set(bearer(op2))
        .expect(200);
      expect(list.body).toHaveLength(1);
      // Notes never become messages.
      const messages = await http()
        .get(`/api/v1/conversations/${conversationId}/messages`)
        .set(bearer(owner))
        .expect(200);
      expect(JSON.stringify(messages.body)).not.toContain('перезвонить');
      await http()
        .delete(`/api/v1/conversations/${conversationId}/notes/${note.body.id}`)
        .set(bearer(owner))
        .expect(204);
    });
  });

  describe('customer cards', () => {
    it('edits a card, suggests a duplicate by phone and merges it with its conversations', async () => {
      const a = await seedConversation({ name: 'Азиз', phone: '+992900111222' });
      const b = await seedConversation({ name: 'Aziz WhatsApp', phone: '+992900111222' });
      const updated = await http()
        .patch(`/api/v1/contacts/${a.contactId}`)
        .set(bearer(op1))
        .send({
          tags: ['опт', 'опт'],
          notes: 'Покупает оптом',
          language: 'tg',
          phone: '+992 900 111-222',
        })
        .expect(200);
      const card = updated.body as ContactDetail;
      expect(card).toMatchObject({
        tags: ['опт'],
        notes: 'Покупает оптом',
        language: 'tg',
        phone: '+992900111222',
      });
      expect(card.duplicates.map((d) => [d.id, d.reason])).toContainEqual([b.contactId, 'phone']);

      const merged = await http()
        .post(`/api/v1/contacts/${a.contactId}/merge`)
        .set(bearer(op1))
        .send({ sourceId: b.contactId })
        .expect(200);
      const result = merged.body as ContactDetail;
      expect(result.identities).toHaveLength(2);
      expect(result.conversations.map((c) => c.id)).toEqual(
        expect.arrayContaining([a.conversationId, b.conversationId]),
      );
      expect(result.duplicates).toEqual([]);
      await http().get(`/api/v1/contacts/${b.contactId}`).set(bearer(op1)).expect(404);
      await http()
        .post(`/api/v1/contacts/${a.contactId}/merge`)
        .set(bearer(op1))
        .send({ sourceId: a.contactId })
        .expect(400);
      const tags = await http().get('/api/v1/contacts/tags').set(bearer(op1)).expect(200);
      expect(tags.body).toContain('опт');
      const search = await http().get('/api/v1/contacts?q=азиз').set(bearer(op1)).expect(200);
      expect((search.body.items as { id: string }[]).map((c) => c.id)).toEqual([a.contactId]);
    });

    it('exports CSV and deletes a contact with its conversations (managers only)', async () => {
      const { contactId, conversationId } = await seedConversation({
        name: '=cmd|calc',
        phone: '+992900333444',
      });
      await http().get('/api/v1/contacts/export.csv').set(bearer(op1)).expect(403);
      const csv = await http().get('/api/v1/contacts/export.csv').set(bearer(owner)).expect(200);
      expect(csv.headers['content-type']).toContain('text/csv');
      expect(csv.text).toContain("'=cmd|calc");
      await http().delete(`/api/v1/contacts/${contactId}`).set(bearer(op1)).expect(403);
      await http().delete(`/api/v1/contacts/${contactId}`).set(bearer(owner)).expect(204);
      const left = await prisma.withTenant(owner.tenant.id, (tx) =>
        tx.message.count({ where: { tenantId: owner.tenant.id, conversationId } }),
      );
      expect(left).toBe(0);
    });
  });

  describe('plan limits', () => {
    it('stops adding users above the plan and reports usage', async () => {
      const usage = await http().get('/api/v1/company/usage').set(bearer(owner)).expect(200);
      expect(usage.body).toMatchObject({ plan: 'trial', limits: { users: 5 } });
      expect(usage.body.usage.users).toBe(3);
      await addUser('operator', 'Четвёртый');
      await addUser('operator', 'Пятый');
      const res = await http()
        .post('/api/v1/users')
        .set(bearer(owner))
        .send({
          name: 'Шестой',
          email: `${uniq('u')}@example.test`,
          role: 'operator',
          password: PASSWORD,
        })
        .expect(409);
      expect(res.body.error).toMatchObject({
        code: 'PLAN_LIMIT',
        details: { resource: 'users', limit: 5 },
      });
      const after = await http().get('/api/v1/company/usage').set(bearer(owner)).expect(200);
      expect(after.body.warnings).toContain('users');
    });
  });

  describe('analytics', () => {
    it('counts conversations, AI-resolved share, first response and handoffs; operators see their own', async () => {
      const t = owner.tenant.id;
      const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000);
      // AI answered in 8 s and the customer went quiet: resolved by AI.
      const ai = await seedConversation({ mode: 'ai', createdAt: twoDaysAgo });
      // Handed off, an operator answered in 60 s.
      const op = await seedConversation({ assigneeId: op1.user.id, createdAt: twoDaysAgo });
      await prisma.withTenant(t, async (tx) => {
        await tx.message.create({
          data: {
            tenantId: t,
            conversationId: ai.conversationId,
            channelId,
            direction: 'out',
            senderType: 'ai',
            text: 'Да, на 6 месяцев',
            deliveryStatus: 'sent',
            createdAt: new Date(twoDaysAgo.getTime() + 8_000),
          },
        });
        await tx.handoff.create({
          data: {
            tenantId: t,
            conversationId: op.conversationId,
            reason: 'no_knowledge',
            createdAt: new Date(twoDaysAgo.getTime() + 1_000),
          },
        });
        await tx.message.create({
          data: {
            tenantId: t,
            conversationId: op.conversationId,
            channelId,
            direction: 'out',
            senderType: 'operator',
            senderUserId: op1.user.id,
            text: 'Уточню',
            deliveryStatus: 'sent',
            createdAt: new Date(twoDaysAgo.getTime() + 60_000),
          },
        });
      });
      const res = await http()
        .get('/api/v1/analytics/summary?days=7')
        .set(bearer(owner))
        .expect(200);
      const s = res.body as AnalyticsSummary;
      expect(s.ownOnly).toBe(false);
      expect(s.daily).toHaveLength(7);
      expect(s.totals.conversations).toBeGreaterThanOrEqual(2);
      expect(s.totals.aiResolved).toBeGreaterThanOrEqual(1);
      expect(s.totals.handoffs).toBeGreaterThanOrEqual(1);
      expect(s.handoffReasons).toContainEqual({
        reason: 'no_knowledge',
        count: expect.any(Number),
      });
      expect(s.unanswered.map((u) => u.conversationId)).toContain(op.conversationId);
      expect(s.firstResponse.aiMedianSec).toBe(8);
      expect(s.operators.find((o) => o.userId === op1.user.id)).toMatchObject({
        replies: 1,
        medianFirstReplySec: 60,
      });

      const own = await http().get('/api/v1/analytics/summary?days=7').set(bearer(op1)).expect(200);
      const mine = own.body as AnalyticsSummary;
      expect(mine.ownOnly).toBe(true);
      expect(mine.operators.map((o) => o.userId)).toEqual([op1.user.id]);
      expect(mine.totals.aiResolved).toBe(0);
      await http().get('/api/v1/analytics/summary?days=5').set(bearer(owner)).expect(400);
    });
  });
});

describe('Company deletion (e2e)', () => {
  let app: INestApplication;
  afterAll(async () => {
    await app?.close();
  });

  it('only the owner deletes the company, after typing its address; everything goes', async () => {
    app = await createTestApp();
    const prisma = app.get(PrismaService);
    const session = await registerCompany(app);
    const http = () => request(app.getHttpServer());
    const email = `${uniq('u')}@example.test`;
    await http()
      .post('/api/v1/users')
      .set(bearer(session))
      .send({ name: 'Админ', email, role: 'admin', password: PASSWORD })
      .expect(201);
    const admin = (
      await http()
        .post('/api/v1/auth/login')
        .send({ email, password: PASSWORD, company: session.tenant.slug })
    ).body as AuthSession;
    await prisma.withTenant(session.tenant.id, (tx) =>
      tx.contact.create({ data: { tenantId: session.tenant.id, name: 'Клиент' } }),
    );
    await http()
      .delete('/api/v1/company')
      .set(bearer(admin))
      .send({ confirmSlug: session.tenant.slug })
      .expect(403);
    await http()
      .delete('/api/v1/company')
      .set(bearer(session))
      .send({ confirmSlug: 'wrong' })
      .expect(422);
    await http()
      .delete('/api/v1/company')
      .set(bearer(session))
      .send({ confirmSlug: session.tenant.slug })
      .expect(204);
    const left = await prisma.withTenant(session.tenant.id, async (tx) => ({
      tenants: await tx.tenant.count({ where: { id: session.tenant.id } }),
      contacts: await tx.contact.count({ where: { tenantId: session.tenant.id } }),
    }));
    expect(left).toEqual({ tenants: 0, contacts: 0 });
    // The old token no longer works.
    await http().get('/api/v1/users').set(bearer(session)).expect(401);
  });
});

describe('Metrics and API rate limit (e2e)', () => {
  const saved = { ...process.env };
  let app: INestApplication;
  let session: AuthSession;

  beforeAll(async () => {
    process.env.API_RATE_LIMIT_PER_MIN = '3';
    process.env.METRICS_TOKEN = 'metrics-token-for-tests-0123456789';
    app = await createTestApp();
    session = await registerCompany(app);
  });

  afterAll(async () => {
    process.env.API_RATE_LIMIT_PER_MIN = saved.API_RATE_LIMIT_PER_MIN;
    if (saved.METRICS_TOKEN === undefined) delete process.env.METRICS_TOKEN;
    else process.env.METRICS_TOKEN = saved.METRICS_TOKEN;
    if (session) await deleteTenants(app, [session.tenant.id]);
    await app?.close();
  });

  it('serves Prometheus metrics only with the token', async () => {
    const http = request(app.getHttpServer());
    await http.get('/metrics').expect(401);
    await http.get('/metrics').set('Authorization', 'Bearer wrong').expect(401);
    const res = await http
      .get('/metrics')
      .set('Authorization', 'Bearer metrics-token-for-tests-0123456789')
      .expect(200);
    expect(res.text).toContain('javob_queue_jobs{queue="ingest",state="waiting"}');
    expect(res.text).toContain('javob_outbound_messages_15m{result="failed"}');
  });

  it('limits authenticated calls per user per minute', async () => {
    const http = request(app.getHttpServer());
    for (let i = 0; i < 3; i++) await http.get('/api/v1/users').set(bearer(session)).expect(200);
    const res = await http.get('/api/v1/users').set(bearer(session)).expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    // Public routes are not counted.
    await http.get('/health').expect(200);
  });
});
