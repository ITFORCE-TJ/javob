import { type INestApplication, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  type AiRunItem,
  type AiSettingsItem,
  type AuthSession,
  type ChannelItem,
  type ConversationDetail,
  type ConversationPage,
  type KbDocumentItem,
  type KbSearchResult,
  type MessagePage,
  type TemplateItem,
} from '@javob/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AiProviders } from '../src/ai/ai-providers.module';
import { type FakeLlmClient } from '../src/ai/providers/fake-llm.client';
import { PrismaService } from '../src/prisma/prisma.service';
import { startWorkers, type RunningWorkers } from '../src/worker/processors';
import { WorkerModule } from '../src/worker/worker.module';
import { bearer, createTestApp, deleteTenants, PASSWORD, registerCompany, uniq } from './helpers';
import { TelegramMock, waitFor } from './telegram-mock';

const BOT_TOKEN = '7012345699:AAHaiTestTokenForE2eOnly_abcdefghijkl';
const BOT_ID = 7012345699;
const SECRET_HEADER = 'X-Telegram-Bot-Api-Secret-Token';

const FAQ = [
  'Доставка по Душанбе бесплатная, привозим за 1-2 дня после оплаты.',
  '',
  'Гарантия на всю мебель 12 месяцев. Если сломалась ножка или механизм, мастер приедет бесплатно.',
  '',
  'Магазин работает каждый день с 9:00 до 20:00, адрес: улица Рудаки 15.',
].join('\n');

let updateId = 1;
function customerUpdate(chatId: number, text: string) {
  const id = updateId++;
  return {
    update_id: id,
    message: {
      message_id: id,
      from: { id: chatId, is_bot: false, first_name: 'Покупатель' },
      chat: { id: chatId, first_name: 'Покупатель', type: 'private' },
      date: Math.floor(Date.now() / 1000),
      text,
    },
  };
}

describe('AI layer: knowledge base, templates, AI replies and handoff (e2e)', () => {
  const telegram = new TelegramMock();
  const saved = { ...process.env };
  let app: INestApplication;
  let worker: INestApplicationContext;
  let workers: RunningWorkers;
  let llm: FakeLlmClient;
  let a: AuthSession;
  let b: AuthSession;
  let operator: AuthSession;
  let channel: ChannelItem;
  let webhookSecret: string;
  let faqDoc: KbDocumentItem;
  const http = () => request(app.getHttpServer());

  const sendCustomer = (chatId: number, text: string) =>
    http()
      .post(`/webhooks/telegram/${channel.id}`)
      .set(SECRET_HEADER, webhookSecret)
      .send(customerUpdate(chatId, text))
      .expect(200);

  const conversationOf = async (chatId: number) => {
    const page = (await http().get('/api/v1/conversations').set(bearer(a)).expect(200))
      .body as ConversationPage;
    return page.items.find(
      (c) => c.contact.name === 'Покупатель' && c.id && chatIds.get(c.id) === chatId,
    );
  };
  const chatIds = new Map<string, number>();

  /** Waits for the conversation of this chat to exist and remembers its id. */
  const waitConversation = async (chatId: number, known: Set<string>) =>
    waitFor(async () => {
      const page = (await http().get('/api/v1/conversations').set(bearer(a)).expect(200))
        .body as ConversationPage;
      const c = page.items.find((i) => !known.has(i.id));
      if (c) {
        known.add(c.id);
        chatIds.set(c.id, chatId);
      }
      return c;
    });

  const messages = async (conversationId: string) =>
    (
      (
        await http()
          .get(`/api/v1/conversations/${conversationId}/messages`)
          .set(bearer(a))
          .expect(200)
      ).body as MessagePage
    ).items;

  const detail = async (conversationId: string) =>
    (await http().get(`/api/v1/conversations/${conversationId}`).set(bearer(a)).expect(200))
      .body as ConversationDetail;

  const sentTexts = (chatId: number) =>
    telegram
      .callsTo('sendMessage')
      .filter((c) => c.token === BOT_TOKEN && String(c.body.chat_id) === String(chatId))
      .map((c) => c.body.text as string);

  const known = new Set<string>();

  beforeAll(async () => {
    const telegramUrl = await telegram.start();
    telegram.bots.set(BOT_TOKEN, { id: BOT_ID, username: 'javob_ai_e2e_bot' });
    Object.assign(process.env, {
      TELEGRAM_API_URL: telegramUrl,
      PUBLIC_API_URL: 'https://api.e2e.example.test',
      AI_PROVIDER: 'fake',
      EMBEDDINGS_PROVIDER: 'fake',
    });
    app = await createTestApp();
    worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
    workers = await startWorkers(worker, { maintenance: false });
    llm = worker.get(AiProviders).llm as FakeLlmClient;
    a = await registerCompany(app, { companyName: 'Бахор Мебель' });
    b = await registerCompany(app);

    const email = `${uniq()}@example.test`;
    await http()
      .post('/api/v1/users')
      .set(bearer(a))
      .send({ name: 'Оператор', email, role: 'operator', password: PASSWORD })
      .expect(201);
    operator = (
      await http().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(200)
    ).body as AuthSession;

    channel = (
      await http()
        .post('/api/v1/channels/telegram')
        .set(bearer(a))
        .send({ token: BOT_TOKEN })
        .expect(201)
    ).body as ChannelItem;
    webhookSecret = telegram.callsTo('setWebhook').at(-1)!.body.secret_token as string;
  });

  afterAll(async () => {
    await workers?.close();
    await worker?.close();
    if (a && b) await deleteTenants(app, [a.tenant.id, b.tenant.id]);
    await app?.close();
    await telegram.stop();
    process.env = saved;
  });

  it('AI settings: defaults, operator cannot change, owner can', async () => {
    const settings = (await http().get('/api/v1/ai/settings').set(bearer(a)).expect(200))
      .body as AiSettingsItem;
    expect(settings).toMatchObject({
      defaultMode: 'ai_draft',
      confidenceThreshold: 0.7,
      model: null,
      defaultModel: 'claude-opus-5-6',
      aiAvailable: true,
      knowledgeAvailable: true,
      workingHours: { enabled: false },
    });
    await http()
      .put('/api/v1/ai/settings')
      .set(bearer(operator))
      .send({ replyDelaySec: 0 })
      .expect(403);
    await http().put('/api/v1/ai/settings').set(bearer(a)).send({ model: 'gpt-4o' }).expect(400);
    const updated = (
      await http()
        .put('/api/v1/ai/settings')
        .set(bearer(a))
        .send({
          replyDelaySec: 0,
          personaPrompt: 'Мебельный магазин в Душанбе.',
          handoffKeywords: ['Возврат'],
        })
        .expect(200)
    ).body as AiSettingsItem;
    expect(updated).toMatchObject({ replyDelaySec: 0, handoffKeywords: ['возврат'] });
  });

  it('templates: create, validate, roles, update, isolation', async () => {
    await http()
      .post('/api/v1/templates')
      .set(bearer(a))
      .send({ title: 'Пусто', triggerKeywords: ['x'] })
      .expect(400);
    await http()
      .post('/api/v1/templates')
      .set(bearer(operator))
      .send({ title: 'Нельзя', bodyRu: 'x' })
      .expect(403);
    const created = (
      await http()
        .post('/api/v1/templates')
        .set(bearer(a))
        .send({
          title: 'Цена дивана',
          triggerKeywords: ['цена дивана', 'Нархи диван'],
          bodyRu: 'Диван «Бахор» стоит 3200 сомони.',
          bodyTg: 'Нархи диван «Баҳор» 3200 сомонӣ аст.',
          priority: 10,
        })
        .expect(201)
    ).body as TemplateItem;
    expect(created.triggerKeywords).toEqual(['цена дивана', 'нархи диван']);
    const list = (await http().get('/api/v1/templates').set(bearer(operator)).expect(200))
      .body as TemplateItem[];
    expect(list.map((t) => t.id)).toEqual([created.id]);
    await http()
      .patch(`/api/v1/templates/${created.id}`)
      .set(bearer(a))
      .send({ priority: 20 })
      .expect(200);
    await http()
      .patch(`/api/v1/templates/${created.id}`)
      .set(bearer(b))
      .send({ priority: 1 })
      .expect(404);
    await http().delete(`/api/v1/templates/${created.id}`).set(bearer(b)).expect(404);
    expect((await http().get('/api/v1/templates').set(bearer(b)).expect(200)).body).toEqual([]);
  });

  it('knowledge: text and file documents are indexed and searchable, per company', async () => {
    faqDoc = (
      await http()
        .post('/api/v1/knowledge/documents/text')
        .set(bearer(a))
        .send({ title: 'Частые вопросы', text: FAQ })
        .expect(201)
    ).body as KbDocumentItem;
    expect(faqDoc.status).toBe('processing');
    const fileDoc = (
      await http()
        .post('/api/v1/knowledge/documents/file')
        .set(bearer(a))
        .attach('file', Buffer.from('Кровать «Нур» 160x200, цвет белый.'), 'кровати.txt')
        .expect(201)
    ).body as KbDocumentItem;
    expect(fileDoc).toMatchObject({
      sourceType: 'file',
      sourceRef: 'кровати.txt',
      title: 'кровати',
    });

    await waitFor(async () => {
      const docs = (await http().get('/api/v1/knowledge/documents').set(bearer(a)).expect(200))
        .body as KbDocumentItem[];
      return docs.length === 2 && docs.every((d) => d.status === 'ready') ? docs : null;
    });

    const search = (
      await http()
        .get('/api/v1/knowledge/search')
        .query({ q: 'гарантия на мебель' })
        .set(bearer(a))
        .expect(200)
    ).body as KbSearchResult;
    expect(search.hits[0]).toMatchObject({
      documentId: faqDoc.id,
      documentTitle: 'Частые вопросы',
    });
    expect(search.hits[0]!.score).toBeGreaterThan(search.minScore);

    // Company B finds nothing of A and cannot touch A's documents.
    const other = (
      await http()
        .get('/api/v1/knowledge/search')
        .query({ q: 'гарантия на мебель' })
        .set(bearer(b))
        .expect(200)
    ).body as KbSearchResult;
    expect(other.hits).toEqual([]);
    await http().delete(`/api/v1/knowledge/documents/${faqDoc.id}`).set(bearer(b)).expect(404);
    await http()
      .post(`/api/v1/knowledge/documents/${faqDoc.id}/reindex`)
      .set(bearer(b))
      .expect(404);
    await http()
      .get('/api/v1/knowledge/search')
      .query({ q: 'x' })
      .set(bearer(operator))
      .expect(403);

    // Unreadable files and internal addresses are refused.
    await http()
      .post('/api/v1/knowledge/documents/file')
      .set(bearer(a))
      .attach('file', Buffer.from([0xff, 0xd8, 0xff]), 'photo.jpg')
      .expect(400)
      .expect((r) => expect(r.body.error.code).toBe('UNSUPPORTED_FILE'));
    for (const url of [
      'http://localhost/admin',
      'http://169.254.169.254/latest',
      'ftp://example.com/a',
    ]) {
      await http()
        .post('/api/v1/knowledge/documents/url')
        .set(bearer(a))
        .send({ url })
        .expect((r) => expect([400]).toContain(r.status));
    }

    // Deleting a document removes its chunks.
    await http().delete(`/api/v1/knowledge/documents/${fileDoc.id}`).set(bearer(a)).expect(204);
    const chunks = await app
      .get(PrismaService)
      .withTenant(a.tenant.id, (tx) => tx.kbChunk.count({ where: { documentId: fileDoc.id } }));
    expect(chunks).toBe(0);
  });

  it('draft mode: the AI drafts an answer from the knowledge base, the operator sends it', async () => {
    await sendCustomer(9100001, 'Здравствуйте! Сколько стоит доставка по Душанбе?');
    const conv = await waitConversation(9100001, known);
    expect(conv.mode).toBe('ai_draft');
    const draft = await waitFor(async () => (await messages(conv.id)).find((m) => m.isDraft));
    expect(draft).toMatchObject({ senderType: 'ai', direction: 'out' });
    expect(draft.text).toContain('Доставка по Душанбе бесплатная');
    expect(sentTexts(9100001)).toEqual([]); // nothing goes out by itself in draft mode

    await http()
      .post(`/api/v1/conversations/${conv.id}/draft/send`)
      .set(bearer(operator))
      .send({})
      .expect(201);
    await waitFor(async () => sentTexts(9100001).some((t) => t.includes('Доставка по Душанбе')));
    const sent = (await messages(conv.id)).find((m) => m.id === draft.id)!;
    expect(sent).toMatchObject({ isDraft: false, senderType: 'ai' });
    expect((await detail(conv.id)).mode).toBe('ai_draft');
    await http()
      .post(`/api/v1/conversations/${conv.id}/draft/send`)
      .set(bearer(a))
      .send({})
      .expect(404);
  });

  it('draft mode: an edited draft is sent as the operator; a rejected one disappears', async () => {
    const conv = (await conversationOf(9100001))!;
    await sendCustomer(9100001, 'А гарантия есть на мебель?');
    const draft = await waitFor(async () => (await messages(conv.id)).find((m) => m.isDraft));
    await http()
      .post(`/api/v1/conversations/${conv.id}/draft/send`)
      .set(bearer(operator))
      .send({ text: 'Да, гарантия 12 месяцев на всю мебель.' })
      .expect(201)
      .expect((r) =>
        expect(r.body).toMatchObject({
          id: draft.id,
          senderType: 'operator',
          senderUserId: operator.user.id,
        }),
      );

    llm.enqueue({ reply: 'Магазин работает каждый день с 9:00 до 20:00.', confidence: 0.9 });
    await sendCustomer(9100001, 'Во сколько открывается магазин?');
    await waitFor(async () => (await messages(conv.id)).find((m) => m.isDraft));
    await http().delete(`/api/v1/conversations/${conv.id}/draft`).set(bearer(a)).expect(204);
    expect((await messages(conv.id)).some((m) => m.isDraft)).toBe(false);
  });

  it('automatic mode: a template answers without the LLM and is sent at once', async () => {
    const conv = (await conversationOf(9100001))!;
    await http()
      .patch(`/api/v1/conversations/${conv.id}`)
      .set(bearer(a))
      .send({ mode: 'ai' })
      .expect(200);
    const callsBefore = llm.calls.length;
    await sendCustomer(9100001, 'Подскажите цену дивана Бахор');
    await waitFor(async () => sentTexts(9100001).includes('Диван «Бахор» стоит 3200 сомони.'));
    expect(llm.calls.length).toBe(callsBefore);

    // Tajik question -> Tajik body of the same template.
    await sendCustomer(9100001, 'Салом! Нархи диван чанд аст?');
    await waitFor(async () => sentTexts(9100001).includes('Нархи диван «Баҳор» 3200 сомонӣ аст.'));
  });

  it('automatic mode: a handoff keyword passes the chat to an operator, who can give it back', async () => {
    const conv = (await conversationOf(9100001))!;
    await sendCustomer(9100001, 'Позовите живого человека, пожалуйста');
    const handed = await waitFor(async () => {
      const d = await detail(conv.id);
      return d.mode === 'human' ? d : null;
    });
    expect(handed.handoff).toMatchObject({ reason: 'keyword' });
    await waitFor(async () =>
      sentTexts(9100001).includes('Передаю ваш вопрос специалисту, он скоро ответит.'),
    );

    // While a person handles it, the AI stays quiet.
    const sentBefore = sentTexts(9100001).length;
    await sendCustomer(9100001, 'Сколько стоит доставка по Душанбе?');
    await new Promise((r) => setTimeout(r, 800));
    expect(sentTexts(9100001).length).toBe(sentBefore);

    const back = (
      await http()
        .patch(`/api/v1/conversations/${conv.id}`)
        .set(bearer(a))
        .send({ mode: 'ai' })
        .expect(200)
    ).body as ConversationDetail;
    expect(back).toMatchObject({ mode: 'ai', handoff: null, assigneeId: null });
  });

  it('automatic mode: nothing in the knowledge base -> operator', async () => {
    await sendCustomer(9100002, 'Продаёте ли вы холодильники Samsung?');
    const conv = await waitConversation(9100002, known);
    await http()
      .patch(`/api/v1/conversations/${conv.id}`)
      .set(bearer(a))
      .send({ mode: 'ai' })
      .expect(200);
    const callsBefore = llm.calls.length;
    await sendCustomer(9100002, 'Продаёте ли вы холодильники Samsung?');
    const d = await waitFor(async () => {
      const x = await detail(conv.id);
      return x.mode === 'human' ? x : null;
    });
    expect(d.handoff?.reason).toBe('no_knowledge');
    expect(llm.calls.length).toBe(callsBefore);
    await waitFor(async () =>
      sentTexts(9100002).includes('Передаю ваш вопрос специалисту, он скоро ответит.'),
    );
  });

  it('automatic mode: AI errors twice -> operator, the customer is not left without an answer', async () => {
    await sendCustomer(9100003, 'Здравствуйте');
    const conv = await waitConversation(9100003, known);
    await http()
      .patch(`/api/v1/conversations/${conv.id}`)
      .set(bearer(a))
      .send({ mode: 'ai' })
      .expect(200);
    llm.reset();
    llm.enqueue(new Error('Claude timeout'));
    llm.enqueue(new Error('Claude timeout'));
    await sendCustomer(9100003, 'Какая гарантия на мебель?');
    const d = await waitFor(async () => {
      const x = await detail(conv.id);
      return x.mode === 'human' ? x : null;
    }, 15_000);
    expect(d.handoff?.reason).toBe('error');
    await waitFor(async () =>
      sentTexts(9100003).includes('Передаю ваш вопрос специалисту, он скоро ответит.'),
    );
  });

  it('AI decisions are logged with tokens and cost; usage counted for the month', async () => {
    const runs = (await http().get('/api/v1/ai/runs').set(bearer(a)).expect(200))
      .body as AiRunItem[];
    expect(runs.some((r) => r.decision === 'draft' && r.source === 'llm' && r.tokensIn > 0)).toBe(
      true,
    );
    expect(runs.some((r) => r.decision === 'reply' && r.source === 'template')).toBe(true);
    expect(runs.some((r) => r.decision === 'handoff' && r.handoffReason === 'keyword')).toBe(true);
    expect((await http().get('/api/v1/ai/runs').set(bearer(b)).expect(200)).body).toEqual([]);
    await http().get('/api/v1/ai/runs').set(bearer(operator)).expect(403);
    const usage = await app
      .get(PrismaService)
      .withTenant(a.tenant.id, (tx) =>
        tx.usageCounter.findFirst({ where: { tenantId: a.tenant.id } }),
      );
    expect(usage?.aiReplies).toBeGreaterThanOrEqual(3);
  });
});
