import { type INestApplication, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  type AuthSession,
  type ChannelItem,
  type ConversationDetail,
  type ConversationPage,
  type MessageItem,
  type MessagePage,
  type RealtimeTicket,
  type TelegramBusinessLink,
} from '@javob/shared';
import { type AddressInfo } from 'node:net';
import { io as connectSocket, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service';
import { startWorkers, type RunningWorkers } from '../src/worker/processors';
import { WorkerModule } from '../src/worker/worker.module';
import { WebhookEventsRepository } from '../src/webhooks/webhook-events.repository';
import { IngestService } from '../src/ingest/ingest.service';
import { bearer, createTestApp, deleteTenants, registerCompany } from './helpers';
import { TelegramMock, waitFor } from './telegram-mock';

const BOT_TOKEN = '7012345678:AAHtestTokenForE2eOnly_abcdefghijklmn';
const BOT_ID = 7012345678;
const SHARED_TOKEN = '7099999999:AAHsharedBotTokenForE2e_abcdefghijk';
const SHARED_SECRET = 'shared-webhook-secret-for-e2e-tests';
const SECRET_HEADER = 'X-Telegram-Bot-Api-Secret-Token';

/** A private-chat text message from a customer, as Telegram sends it to a company bot. */
function customerUpdate(chatId: number, messageId: number, text: string) {
  return {
    update_id: messageId,
    message: {
      message_id: messageId,
      from: { id: chatId, is_bot: false, first_name: 'Клиент', username: `client${chatId}` },
      chat: { id: chatId, first_name: 'Клиент', type: 'private' },
      date: Math.floor(Date.now() / 1000),
      text,
    },
  };
}

describe('Telegram channel and inbox (e2e)', () => {
  const telegram = new TelegramMock();
  let app: INestApplication;
  let worker: INestApplicationContext;
  let workers: RunningWorkers;
  let baseUrl: string;
  let a: AuthSession;
  let b: AuthSession;
  let channel: ChannelItem;
  let webhookSecret: string;
  let conversationId: string;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const telegramUrl = await telegram.start();
    telegram.bots.set(BOT_TOKEN, { id: BOT_ID, username: 'javob_e2e_bot' });
    telegram.bots.set(SHARED_TOKEN, { id: 7099999999, username: 'JavobE2eBot' });
    process.env.TELEGRAM_API_URL = telegramUrl;
    process.env.PUBLIC_API_URL = 'https://api.e2e.example.test';
    process.env.TELEGRAM_SHARED_BOT_TOKEN = SHARED_TOKEN;
    process.env.TELEGRAM_SHARED_BOT_USERNAME = 'JavobE2eBot';
    process.env.TELEGRAM_SHARED_WEBHOOK_SECRET = SHARED_SECRET;

    app = await createTestApp();
    await app.listen(0, '127.0.0.1');
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
    workers = await startWorkers(worker, { maintenance: false });
    a = await registerCompany(app);
    b = await registerCompany(app);
  });

  afterAll(async () => {
    await workers?.close();
    await worker?.close();
    if (a && b) await deleteTenants(app, [a.tenant.id, b.tenant.id]);
    await app?.close();
    await telegram.stop();
  });

  it('connects a company bot by token: getMe, setWebhook with a secret, token stored encrypted', async () => {
    await http()
      .post('/api/v1/channels/telegram')
      .set(bearer(a))
      .send({ token: '7012345678:AAHwrongTokenForE2eOnly_abcdefghijklm' })
      .expect(422)
      .expect((res) => expect(res.body.error.code).toBe('CHANNEL_TOKEN_INVALID'));

    const res = await http()
      .post('/api/v1/channels/telegram')
      .set(bearer(a))
      .send({ token: BOT_TOKEN })
      .expect(201);
    channel = res.body as ChannelItem;
    expect(channel).toMatchObject({
      type: 'telegram',
      mode: 'bot',
      name: '@javob_e2e_bot',
      externalId: String(BOT_ID),
      status: 'active',
    });
    expect(JSON.stringify(res.body)).not.toContain(BOT_TOKEN);

    const setWebhook = telegram.callsTo('setWebhook').at(-1)!;
    expect(setWebhook.token).toBe(BOT_TOKEN);
    expect(setWebhook.body.url).toBe(
      `https://api.e2e.example.test/webhooks/telegram/${channel.id}`,
    );
    webhookSecret = setWebhook.body.secret_token as string;
    expect(webhookSecret).toMatch(/^[A-Za-z0-9_-]{32}$/);

    const row = await app
      .get(PrismaService)
      .withTenant(a.tenant.id, (tx) => tx.channel.findUniqueOrThrow({ where: { id: channel.id } }));
    expect(Buffer.from(row.credentials!).includes(Buffer.from(BOT_TOKEN))).toBe(false);
    expect(row.webhookSecretHash).not.toBe(webhookSecret);

    // The same bot cannot be connected by another company.
    await http()
      .post('/api/v1/channels/telegram')
      .set(bearer(b))
      .send({ token: BOT_TOKEN })
      .expect(409);
    // Operators cannot connect channels.
    await http()
      .get('/api/v1/channels')
      .set(bearer(b))
      .expect(200)
      .expect((r) => expect(r.body).toEqual([]));
  });

  it('rejects webhooks without the right secret', async () => {
    const update = customerUpdate(5550101, 1, 'test');
    await http().post(`/webhooks/telegram/${channel.id}`).send(update).expect(401);
    await http()
      .post(`/webhooks/telegram/${channel.id}`)
      .set(SECRET_HEADER, 'wrong-secret-wrong-secret-wrong-sec')
      .send(update)
      .expect(401);
    await http()
      .post('/webhooks/telegram/not-a-channel')
      .set(SECRET_HEADER, webhookSecret)
      .send(update)
      .expect(404);
  });

  it('a customer message reaches the inbox once, even when Telegram delivers it twice', async () => {
    const socket = await openSocket(a);
    const received: MessageItem[] = [];
    socket.on('message.created', (m: MessageItem) => received.push(m));

    const update = customerUpdate(5550101, 77, 'Салом! Диван есть?');
    const started = Date.now();
    for (let i = 0; i < 2; i++) {
      await http()
        .post(`/webhooks/telegram/${channel.id}`)
        .set(SECRET_HEADER, webhookSecret)
        .send(update)
        .expect(200, { ok: true });
    }

    const page = await waitFor(async () => {
      const res = await http().get('/api/v1/conversations').set(bearer(a)).expect(200);
      const body = res.body as ConversationPage;
      return body.items.length ? body : null;
    });
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(page.items).toHaveLength(1);
    const item = page.items[0]!;
    conversationId = item.id;
    expect(item).toMatchObject({
      mode: 'human',
      unreadCount: 1,
      contact: { name: 'Клиент', profileName: '@client5550101' },
      channel: { id: channel.id, type: 'telegram' },
      lastMessage: { text: 'Салом! Диван есть?', direction: 'in', senderType: 'contact' },
    });

    // Both deliveries are processed (one is a duplicate) before counting.
    await new Promise((resolve) => setTimeout(resolve, 500));
    const messages = (
      await http()
        .get(`/api/v1/conversations/${conversationId}/messages`)
        .set(bearer(a))
        .expect(200)
    ).body as MessagePage;
    expect(messages.items).toHaveLength(1);
    expect(messages.items[0]).toMatchObject({ direction: 'in', text: 'Салом! Диван есть?' });

    await waitFor(async () => received.length > 0);
    expect(received[0]?.conversationId).toBe(conversationId);
    socket.disconnect();

    // Tenant B sees none of it.
    const other = (await http().get('/api/v1/conversations').set(bearer(b)).expect(200))
      .body as ConversationPage;
    expect(other.items).toEqual([]);
  });

  it('a second chat with the same Telegram message_id is a different message', async () => {
    await http()
      .post(`/webhooks/telegram/${channel.id}`)
      .set(SECRET_HEADER, webhookSecret)
      .send(customerUpdate(5550102, 77, 'Другой клиент'))
      .expect(200);
    await waitFor(async () => {
      const body = (await http().get('/api/v1/conversations').set(bearer(a)))
        .body as ConversationPage;
      return body.items.length === 2;
    });
  });

  it('operator reply is sent to Telegram and retried after 429 retry_after', async () => {
    telegram.once('sendMessage', 429, {
      ok: false,
      error_code: 429,
      description: 'Too Many Requests: retry after 1',
      parameters: { retry_after: 1 },
    });
    const before = telegram.callsTo('sendMessage').length;
    const sent = await http()
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .set(bearer(a))
      .send({ text: 'Да, есть. Доставка завтра.' })
      .expect(201);
    expect(sent.body).toMatchObject({
      direction: 'out',
      senderType: 'operator',
      deliveryStatus: 'pending',
    });

    const done = await waitFor(async () => {
      const page = (
        await http().get(`/api/v1/conversations/${conversationId}/messages`).set(bearer(a))
      ).body as MessagePage;
      const m = page.items.find((x) => x.id === sent.body.id);
      return m?.deliveryStatus === 'sent' ? m : null;
    }, 15_000);
    expect(done.errorCode).toBeNull();

    const calls = telegram.callsTo('sendMessage').slice(before);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.at - calls[0]!.at).toBeGreaterThanOrEqual(900);
    expect(calls[1]).toMatchObject({
      token: BOT_TOKEN,
      body: { chat_id: '5550101', text: 'Да, есть. Доставка завтра.' },
    });

    const detail = (
      await http().get(`/api/v1/conversations/${conversationId}`).set(bearer(a)).expect(200)
    ).body as ConversationDetail;
    expect(detail).toMatchObject({
      mode: 'human',
      assigneeId: a.user.id,
      unreadCount: 0,
      canReply: true,
    });
  });

  it('a permanent Telegram error marks the reply failed', async () => {
    telegram.once('sendMessage', 403, {
      ok: false,
      error_code: 403,
      description: 'Forbidden: bot was blocked by the user',
    });
    const sent = await http()
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .set(bearer(a))
      .send({ text: 'Вы тут?' })
      .expect(201);
    const failed = await waitFor(async () => {
      const page = (
        await http().get(`/api/v1/conversations/${conversationId}/messages`).set(bearer(a))
      ).body as MessagePage;
      const m = page.items.find((x) => x.id === sent.body.id);
      return m?.deliveryStatus === 'failed' ? m : null;
    });
    expect(failed.errorCode).toBe('BLOCKED');
  });

  it('filters, mode switch, read and close', async () => {
    const mine = (await http().get('/api/v1/conversations?filter=mine').set(bearer(a)))
      .body as ConversationPage;
    expect(mine.items.map((c) => c.id)).toEqual([conversationId]);
    await http()
      .patch(`/api/v1/conversations/${conversationId}`)
      .set(bearer(a))
      .send({ mode: 'ai' })
      .expect(200);
    const ai = (await http().get('/api/v1/conversations?filter=ai').set(bearer(a)))
      .body as ConversationPage;
    expect(ai.items.map((c) => c.id)).toContain(conversationId);
    const human = (await http().get('/api/v1/conversations?filter=human').set(bearer(a)))
      .body as ConversationPage;
    expect(human.items.map((c) => c.id)).not.toContain(conversationId);

    await http().post(`/api/v1/conversations/${conversationId}/read`).set(bearer(a)).expect(200);
    await http()
      .patch(`/api/v1/conversations/${conversationId}`)
      .set(bearer(a))
      .send({ status: 'closed' })
      .expect(200);
    await http()
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .set(bearer(a))
      .send({ text: 'x' })
      .expect(409);
    const closed = (await http().get('/api/v1/conversations?status=closed').set(bearer(a)))
      .body as ConversationPage;
    expect(closed.items.map((c) => c.id)).toEqual([conversationId]);

    // A new message from the same chat opens a new conversation.
    await http()
      .post(`/webhooks/telegram/${channel.id}`)
      .set(SECRET_HEADER, webhookSecret)
      .send(customerUpdate(5550101, 78, 'Ещё вопрос'))
      .expect(200);
    await waitFor(async () => {
      const body = (await http().get('/api/v1/conversations').set(bearer(a)))
        .body as ConversationPage;
      return body.items.some(
        (c) => c.lastMessage?.text === 'Ещё вопрос' && c.id !== conversationId,
      );
    });
    // Reopening the old one now conflicts with the new open conversation of that chat.
    await http()
      .patch(`/api/v1/conversations/${conversationId}`)
      .set(bearer(a))
      .send({ status: 'open' })
      .expect(409);
  });

  it('a stored event whose job was lost is processed by the ingest step again (idempotent)', async () => {
    const events = worker.get(WebhookEventsRepository);
    const id = await events.insert(
      'telegram',
      channel.id,
      customerUpdate(5550103, 5, 'Потерянное'),
    );
    const ingest = worker.get(IngestService);
    await expect(ingest.process(id)).resolves.toBe('processed');
    await expect(ingest.process(id)).resolves.toBe('already-processed');
  });

  it('Telegram Business: link token, connection, customer message and reply via the shared bot', async () => {
    const link = (
      await http().post('/api/v1/channels/telegram/business-link').set(bearer(a)).expect(201)
    ).body as TelegramBusinessLink;
    expect(link.url).toMatch(/^https:\/\/t\.me\/JavobE2eBot\?start=[A-Za-z0-9_-]{32}$/);
    const token = new URL(link.url).searchParams.get('start')!;
    const owner = 7770101;

    const shared = (update: unknown) =>
      http()
        .post('/webhooks/telegram/javob')
        .set(SECRET_HEADER, SHARED_SECRET)
        .send(update)
        .expect(200);
    await http()
      .post('/webhooks/telegram/javob')
      .set(SECRET_HEADER, 'nope-nope-nope-nope')
      .send({})
      .expect(401);

    await shared({
      update_id: 1,
      message: {
        message_id: 1,
        from: { id: owner, is_bot: false, first_name: 'Владелец' },
        chat: { id: owner, type: 'private' },
        date: Math.floor(Date.now() / 1000),
        text: `/start ${token}`,
      },
    });
    await waitFor(async () =>
      telegram
        .callsTo('sendMessage')
        .some((c) => c.token === SHARED_TOKEN && c.body.chat_id === String(owner)),
    );

    await shared({
      update_id: 2,
      business_connection: {
        id: 'bc-e2e-1',
        user: { id: owner, is_bot: false, first_name: 'Владелец', username: 'owner_e2e' },
        user_chat_id: owner,
        date: Math.floor(Date.now() / 1000),
        rights: { can_reply: true },
        is_enabled: true,
      },
    });
    const business = await waitFor(async () => {
      const list = (await http().get('/api/v1/channels').set(bearer(a))).body as ChannelItem[];
      return list.find((c) => c.mode === 'business');
    });
    expect(business).toMatchObject({
      externalId: 'bc-e2e-1',
      status: 'active',
      name: 'Telegram Business · @owner_e2e',
    });

    await shared({
      update_id: 3,
      business_message: {
        business_connection_id: 'bc-e2e-1',
        message_id: 10,
        from: { id: 5550201, is_bot: false, first_name: 'Покупатель' },
        chat: { id: 5550201, type: 'private' },
        date: Math.floor(Date.now() / 1000),
        text: 'Добрый день',
      },
    });
    const conv = await waitFor(async () => {
      const body = (await http().get('/api/v1/conversations').set(bearer(a)))
        .body as ConversationPage;
      return body.items.find((c) => c.channel.id === business.id);
    });

    await http()
      .post(`/api/v1/conversations/${conv.id}/messages`)
      .set(bearer(a))
      .send({ text: 'Здравствуйте!' })
      .expect(201);
    const reply = await waitFor(async () =>
      telegram.callsTo('sendMessage').find((c) => c.body.business_connection_id === 'bc-e2e-1'),
    );
    expect(reply).toMatchObject({
      token: SHARED_TOKEN,
      body: { chat_id: '5550201', text: 'Здравствуйте!' },
    });

    // The owner turns the bot off in Telegram: the channel becomes disconnected.
    await shared({
      update_id: 4,
      business_connection: {
        id: 'bc-e2e-1',
        user: { id: owner, is_bot: false, first_name: 'Владелец' },
        user_chat_id: owner,
        date: Math.floor(Date.now() / 1000),
        is_enabled: false,
      },
    });
    await waitFor(async () => {
      const list = (await http().get('/api/v1/channels').set(bearer(a))).body as ChannelItem[];
      return list.find((c) => c.id === business.id)?.status === 'disconnected';
    });
  });

  it('disconnecting a bot deletes its webhook and wipes the token', async () => {
    await http().delete(`/api/v1/channels/${channel.id}`).set(bearer(a)).expect(200);
    expect(telegram.callsTo('deleteWebhook').at(-1)?.token).toBe(BOT_TOKEN);
    const row = await app
      .get(PrismaService)
      .withTenant(a.tenant.id, (tx) => tx.channel.findUniqueOrThrow({ where: { id: channel.id } }));
    expect(row).toMatchObject({
      status: 'disconnected',
      credentials: null,
      webhookSecretHash: null,
    });
    // Late deliveries are refused: the secret is gone.
    await http()
      .post(`/webhooks/telegram/${channel.id}`)
      .set(SECRET_HEADER, webhookSecret)
      .send(customerUpdate(5550101, 99, 'поздно'))
      .expect(401);
  });

  async function openSocket(session: AuthSession): Promise<Socket> {
    const ticket = (await http().post('/api/v1/realtime/ticket').set(bearer(session)).expect(200))
      .body as RealtimeTicket;
    const socket = connectSocket(baseUrl, {
      path: ticket.path,
      auth: { ticket: ticket.ticket },
      transports: ['websocket'],
      reconnection: false,
    });
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
    // A ticket works once.
    const reuse = connectSocket(baseUrl, {
      path: ticket.path,
      auth: { ticket: ticket.ticket },
      transports: ['websocket'],
      reconnection: false,
    });
    await expect(
      new Promise((resolve, reject) => {
        reuse.once('connect', () => resolve('connected'));
        reuse.once('connect_error', (e) => reject(e));
      }),
    ).rejects.toThrow('UNAUTHORIZED');
    reuse.disconnect();
    return socket;
  }
});
