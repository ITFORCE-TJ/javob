import { type INestApplication } from '@nestjs/common';
import { type AuthSession } from '@javob/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SecretsCryptoService } from '../src/crypto/secrets-crypto.service';
import { PrismaService, type TenantTx } from '../src/prisma/prisma.service';
import { bearer, createTestApp, deleteTenants, PASSWORD, registerCompany, uniq } from './helpers';

/**
 * Tenant isolation: company A never sees or changes company B's data, at the API and at the
 * database (Row Level Security) level. Every new tenant-owned table must appear in TENANT_TABLES.
 */
const TENANT_TABLES = [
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
  'usage_counters',
  'users',
  'wa_templates',
  'webhook_events',
];

interface Seeded {
  channelId: string;
  contactId: string;
  conversationId: string;
  messageId: string;
}

async function seed(tx: TenantTx, tenantId: string, crypto: SecretsCryptoService): Promise<Seeded> {
  const channel = await tx.channel.create({
    data: { tenantId, type: 'telegram', mode: 'bot', externalId: uniq('bot'), name: 'Бот' },
  });
  const secret = crypto.encryptJson({ botToken: `123:${tenantId}` }, `channel:${channel.id}`);
  await tx.channel.update({
    where: { id: channel.id },
    data: { credentials: secret.ciphertext, credentialsKeyVer: secret.keyVersion },
  });
  const contact = await tx.contact.create({ data: { tenantId, name: 'Клиент' } });
  const conversation = await tx.conversation.create({
    data: { tenantId, contactId: contact.id, channelId: channel.id, externalChatId: uniq('chat') },
  });
  const message = await tx.message.create({
    data: {
      tenantId,
      conversationId: conversation.id,
      channelId: channel.id,
      direction: 'in',
      senderType: 'contact',
      text: 'Салом',
    },
  });
  return {
    channelId: channel.id,
    contactId: contact.id,
    conversationId: conversation.id,
    messageId: message.id,
  };
}

describe('Tenant isolation (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let a: AuthSession;
  let b: AuthSession;
  let seedA: Seeded;
  let seedB: Seeded;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const crypto = app.get(SecretsCryptoService);
    a = await registerCompany(app);
    b = await registerCompany(app);
    seedA = await prisma.withTenant(a.tenant.id, (tx) => seed(tx, a.tenant.id, crypto));
    seedB = await prisma.withTenant(b.tenant.id, (tx) => seed(tx, b.tenant.id, crypto));
  });

  afterAll(async () => {
    if (a && b) await deleteTenants(app, [a.tenant.id, b.tenant.id]);
    await app?.close();
  });

  describe('database setup', () => {
    it('the app connects as a role that RLS applies to', async () => {
      const [role] = await prisma.$queryRaw<
        { rolsuper: boolean; rolbypassrls: boolean; owns_tables: boolean }[]
      >`
        SELECT r.rolsuper, r.rolbypassrls,
               EXISTS (SELECT 1 FROM pg_tables t WHERE t.schemaname = 'public'
                       AND t.tableowner = current_user) AS owns_tables
        FROM pg_roles r WHERE r.rolname = current_user`;
      expect(role).toEqual({ rolsuper: false, rolbypassrls: false, owns_tables: false });
    });

    it('every table with tenant_id (and tenants) has RLS and a policy', async () => {
      const rows = await prisma.$queryRaw<{ table_name: string; rls: boolean; policies: number }[]>`
        SELECT c.relname AS table_name, c.relrowsecurity AS rls,
               (SELECT count(*)::int FROM pg_policies p
                 WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r'
          AND (c.relname = 'tenants' OR EXISTS (
            SELECT 1 FROM information_schema.columns col
            WHERE col.table_schema = 'public' AND col.table_name = c.relname
              AND col.column_name = 'tenant_id'))
        ORDER BY c.relname`;
      expect(rows.map((r) => r.table_name)).toEqual([...TENANT_TABLES, 'tenants'].sort());
      for (const row of rows) {
        expect({ table: row.table_name, rls: row.rls, hasPolicy: row.policies > 0 }).toEqual({
          table: row.table_name,
          rls: true,
          hasPolicy: true,
        });
      }
    });
  });

  describe('database (Row Level Security)', () => {
    it('without a tenant the app sees nothing', async () => {
      expect(
        await prisma.tenant.findMany({ where: { id: { in: [a.tenant.id, b.tenant.id] } } }),
      ).toEqual([]);
      expect(await prisma.user.count()).toBe(0);
      expect(await prisma.message.count()).toBe(0);
    });

    it('inside tenant A, unfiltered queries return only A rows', async () => {
      await prisma.withTenant(a.tenant.id, async (tx) => {
        const tenantIds = async (rows: Promise<{ tenantId: string }[]>) =>
          new Set((await rows).map((r) => r.tenantId));
        expect(await tenantIds(tx.user.findMany())).toEqual(new Set([a.tenant.id]));
        expect(await tenantIds(tx.channel.findMany())).toEqual(new Set([a.tenant.id]));
        expect(await tenantIds(tx.contact.findMany())).toEqual(new Set([a.tenant.id]));
        expect(await tenantIds(tx.conversation.findMany())).toEqual(new Set([a.tenant.id]));
        expect(await tenantIds(tx.message.findMany())).toEqual(new Set([a.tenant.id]));
        expect(await tenantIds(tx.refreshToken.findMany())).toEqual(new Set([a.tenant.id]));
        expect(await tenantIds(tx.auditLog.findMany())).toEqual(new Set([a.tenant.id]));
        expect(await tenantIds(tx.aiSettings.findMany())).toEqual(new Set([a.tenant.id]));
        expect((await tx.tenant.findMany()).map((t) => t.id)).toEqual([a.tenant.id]);
        expect(await tx.message.findUnique({ where: { id: seedB.messageId } })).toBeNull();
      });
    });

    it('tenant A cannot update, delete or insert rows of tenant B', async () => {
      await prisma.withTenant(a.tenant.id, async (tx) => {
        const updated = await tx.contact.updateMany({
          where: { id: seedB.contactId },
          data: { name: 'hacked' },
        });
        expect(updated.count).toBe(0);
        const deleted = await tx.conversation.deleteMany({ where: { id: seedB.conversationId } });
        expect(deleted.count).toBe(0);
      });
      await expect(
        prisma.withTenant(a.tenant.id, (tx) =>
          tx.contact.create({ data: { tenantId: b.tenant.id, name: 'planted' } }),
        ),
      ).rejects.toThrow(/row-level security|42501/i);
      await expect(
        prisma.withTenant(a.tenant.id, (tx) =>
          tx.contact.update({ where: { id: seedA.contactId }, data: { tenantId: b.tenant.id } }),
        ),
      ).rejects.toThrow(/row-level security|42501/i);

      const bContact = await prisma.withTenant(b.tenant.id, (tx) =>
        tx.contact.findUnique({ where: { id: seedB.contactId } }),
      );
      expect(bContact?.name).toBe('Клиент');
    });

    it('channel credentials are stored encrypted and bound to their row', async () => {
      const crypto = app.get(SecretsCryptoService);
      const [chA, chB] = await Promise.all([
        prisma.withTenant(a.tenant.id, (tx) =>
          tx.channel.findUniqueOrThrow({ where: { id: seedA.channelId } }),
        ),
        prisma.withTenant(b.tenant.id, (tx) =>
          tx.channel.findUniqueOrThrow({ where: { id: seedB.channelId } }),
        ),
      ]);
      expect(Buffer.from(chA.credentials!).includes(Buffer.from(a.tenant.id))).toBe(false);
      expect(crypto.decryptJson(chA.credentials!, `channel:${chA.id}`)).toEqual({
        botToken: `123:${a.tenant.id}`,
      });
      expect(() => crypto.decrypt(chB.credentials!, `channel:${chA.id}`)).toThrow();
    });
  });

  describe('API', () => {
    it("tenant A's users list has no tenant B users", async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/users')
        .set(bearer(a))
        .expect(200);
      const ids = (res.body as { id: string }[]).map((u) => u.id);
      expect(ids).toContain(a.user.id);
      expect(ids).not.toContain(b.user.id);
    });

    it("tenant B's user is 'not found' for tenant A's owner", async () => {
      const http = request(app.getHttpServer());
      await http.patch(`/api/v1/users/${b.user.id}`).set(bearer(a)).send({ name: 'X' }).expect(404);
      await request(app.getHttpServer())
        .delete(`/api/v1/users/${b.user.id}`)
        .set(bearer(a))
        .expect(404);
    });

    it("tenant A's inbox and channels have nothing of tenant B", async () => {
      const http = request(app.getHttpServer());
      const list = await http.get('/api/v1/conversations').set(bearer(a)).expect(200);
      const ids = (list.body as { items: { id: string }[] }).items.map((c) => c.id);
      expect(ids).toContain(seedA.conversationId);
      expect(ids).not.toContain(seedB.conversationId);
      const channels = await http.get('/api/v1/channels').set(bearer(a)).expect(200);
      expect((channels.body as { id: string }[]).map((c) => c.id)).toEqual([seedA.channelId]);
      expect(JSON.stringify(channels.body)).not.toMatch(/credentials|botToken|secret/i);
    });

    it("tenant B's conversation, messages and channel are 'not found' for tenant A", async () => {
      const http = request(app.getHttpServer());
      const conv = `/api/v1/conversations/${seedB.conversationId}`;
      await http.get(conv).set(bearer(a)).expect(404);
      await http.get(`${conv}/messages`).set(bearer(a)).expect(404);
      await http.post(`${conv}/messages`).set(bearer(a)).send({ text: 'x' }).expect(404);
      await http.patch(conv).set(bearer(a)).send({ mode: 'human' }).expect(404);
      await http.post(`${conv}/read`).set(bearer(a)).expect(404);
      await http
        .get(`/api/v1/conversations?cursor=${seedB.conversationId}`)
        .set(bearer(a))
        .expect(200)
        .expect((res) => expect(res.body.items).toEqual([]));
      await http.delete(`/api/v1/channels/${seedB.channelId}`).set(bearer(a)).expect(404);
      const bMessages = await prisma.withTenant(b.tenant.id, (tx) =>
        tx.message.count({ where: { conversationId: seedB.conversationId } }),
      );
      expect(bMessages).toBe(1);
    });

    it("tenant B's templates, documents and AI log are invisible to tenant A", async () => {
      const http = request(app.getHttpServer());
      const { template, document } = await prisma.withTenant(b.tenant.id, async (tx) => ({
        template: await tx.template.create({
          data: { tenantId: b.tenant.id, title: 'B', triggerKeywords: ['b'], bodyRu: 'B' },
        }),
        document: await tx.kbDocument.create({
          data: {
            tenantId: b.tenant.id,
            title: 'B doc',
            sourceType: 'text',
            content: 'B',
            status: 'ready',
          },
        }),
      }));
      expect((await http.get('/api/v1/templates').set(bearer(a)).expect(200)).body).toEqual([]);
      await http
        .patch(`/api/v1/templates/${template.id}`)
        .set(bearer(a))
        .send({ title: 'X' })
        .expect(404);
      await http.delete(`/api/v1/templates/${template.id}`).set(bearer(a)).expect(404);
      expect(
        (await http.get('/api/v1/knowledge/documents').set(bearer(a)).expect(200)).body,
      ).toEqual([]);
      await http.delete(`/api/v1/knowledge/documents/${document.id}`).set(bearer(a)).expect(404);
      expect((await http.get('/api/v1/ai/runs').set(bearer(a)).expect(200)).body).toEqual([]);
      const conv = `/api/v1/conversations/${seedB.conversationId}`;
      await http.post(`${conv}/draft/send`).set(bearer(a)).send({}).expect(404);
      await http.delete(`${conv}/draft`).set(bearer(a)).expect(404);
    });

    it("tenant B's WhatsApp templates cannot be listed, synced or sent by tenant A", async () => {
      const http = request(app.getHttpServer());
      const waChannel = (tenantId: string) => ({
        tenantId,
        type: 'whatsapp' as const,
        mode: 'cloud' as const,
        externalId: uniq('wa'),
        name: 'WhatsApp',
      });
      const bTemplate = await prisma.withTenant(b.tenant.id, async (tx) => {
        const channel = await tx.channel.create({ data: waChannel(b.tenant.id) });
        return tx.waTemplate.create({
          data: {
            tenantId: b.tenant.id,
            channelId: channel.id,
            name: 'b_only',
            language: 'ru',
            category: 'utility',
            status: 'approved',
            components: [{ type: 'BODY', text: 'B' }],
          },
        });
      });
      const aConversation = await prisma.withTenant(a.tenant.id, async (tx) => {
        const channel = await tx.channel.create({ data: waChannel(a.tenant.id) });
        const contact = await tx.contact.create({ data: { tenantId: a.tenant.id } });
        return tx.conversation.create({
          data: {
            tenantId: a.tenant.id,
            contactId: contact.id,
            channelId: channel.id,
            externalChatId: uniq('wa-chat'),
            lastCustomerMsgAt: new Date(),
          },
        });
      });
      await http
        .get(`/api/v1/channels/${bTemplate.channelId}/wa-templates`)
        .set(bearer(a))
        .expect(404);
      await http
        .post(`/api/v1/channels/${bTemplate.channelId}/wa-templates/sync`)
        .set(bearer(a))
        .expect(404);
      await http
        .post(`/api/v1/conversations/${aConversation.id}/messages`)
        .set(bearer(a))
        .send({ template: { templateId: bTemplate.id, params: [] } })
        .expect(404);
    });

    it("tenant B's contacts, notes, tags and numbers stay out of tenant A's week 5 screens", async () => {
      const http = request(app.getHttpServer());
      await prisma.withTenant(b.tenant.id, async (tx) => {
        await tx.contact.update({
          where: { id: seedB.contactId },
          data: { tags: ['b-secret-tag'], phone: '+992900000777' },
        });
        await tx.conversationNote.create({
          data: { tenantId: b.tenant.id, conversationId: seedB.conversationId, text: 'B note' },
        });
      });
      const contact = `/api/v1/contacts/${seedB.contactId}`;
      await http.get(contact).set(bearer(a)).expect(404);
      await http.patch(contact).set(bearer(a)).send({ name: 'X' }).expect(404);
      await http.delete(contact).set(bearer(a)).expect(404);
      // Merging B's contact into A's own one must not move B's data.
      await http
        .post(`/api/v1/contacts/${seedA.contactId}/merge`)
        .set(bearer(a))
        .send({ sourceId: seedB.contactId })
        .expect(404);
      const conv = `/api/v1/conversations/${seedB.conversationId}`;
      await http.get(`${conv}/notes`).set(bearer(a)).expect(404);
      await http.post(`${conv}/notes`).set(bearer(a)).send({ text: 'x' }).expect(404);
      // Assigning A's conversation to B's user fails: the user is not in A's company.
      await http
        .patch(`/api/v1/conversations/${seedA.conversationId}`)
        .set(bearer(a))
        .send({ assignee: b.user.id })
        .expect(404);
      const list = await http.get('/api/v1/contacts').set(bearer(a)).expect(200);
      expect(JSON.stringify(list.body)).not.toContain(seedB.contactId);
      const tags = await http.get('/api/v1/contacts/tags').set(bearer(a)).expect(200);
      expect(tags.body).not.toContain('b-secret-tag');
      const csv = await http.get('/api/v1/contacts/export.csv').set(bearer(a)).expect(200);
      expect(csv.text).not.toContain('900000777');
      const summary = await http.get('/api/v1/analytics/summary?days=7').set(bearer(a)).expect(200);
      const aConversations = await prisma.withTenant(a.tenant.id, (tx) =>
        tx.conversation.count({ where: { tenantId: a.tenant.id } }),
      );
      expect(summary.body.totals.conversations).toBe(aConversations);
      const bCount = await prisma.withTenant(b.tenant.id, (tx) =>
        tx.contact.count({ where: { id: seedB.contactId } }),
      );
      expect(bCount).toBe(1);
    });

    it('a body cannot pick the tenant: users are always created in the caller company', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/users')
        .set(bearer(a))
        .send({
          name: 'Smuggled',
          email: `${uniq()}@e.test`,
          role: 'operator',
          password: PASSWORD,
          tenantId: b.tenant.id,
        })
        .expect(201);
      const inB = await prisma.withTenant(b.tenant.id, (tx) =>
        tx.user.findFirst({ where: { id: res.body.id } }),
      );
      expect(inB).toBeNull();
    });
  });
});
