import { type INestApplication, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  type AuthSession,
  type ChannelItem,
  type ConversationDetail,
  type ConversationPage,
  type MessageItem,
  type MessagePage,
  type MessengerPageOption,
  type MetaChannelsConfig,
  type OAuthStart,
  type WaTemplateItem,
} from '@javob/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signMetaBody } from '../src/channels/adapters/meta/meta-signature';
import { PrismaService } from '../src/prisma/prisma.service';
import { MaintenanceService } from '../src/worker/maintenance.service';
import { startWorkers, type RunningWorkers } from '../src/worker/processors';
import { WorkerModule } from '../src/worker/worker.module';
import { bearer, createTestApp, deleteTenants, registerCompany } from './helpers';
import { MetaMock } from './meta-mock';
import { waitFor } from './telegram-mock';

const APP_ID = '1234567890123';
const APP_SECRET = 'meta-app-secret-for-e2e-tests-only';
const IG_APP_ID = '5550000000001';
const IG_SECRET = 'instagram-app-secret-for-e2e-only';
const VERIFY_TOKEN = 'verify-token-for-e2e-tests-0001';
const WEB = 'https://app.e2e.example.test';
const PHONE_ID = '106540352242901';
const WABA_ID = '102290129340301';
const IG_ID = '17841400000000001';
const PAGE_ID = '110000000000042';
const CUSTOMER_WA = '992900000111';
const CUSTOMER_IG = '531000000000777';
const CUSTOMER_FB = '7200000000000501';

const waMessage = (id: string, text: string, from = CUSTOMER_WA) => ({
  object: 'whatsapp_business_account',
  entry: [
    {
      id: WABA_ID,
      changes: [
        {
          field: 'messages',
          value: {
            messaging_product: 'whatsapp',
            metadata: { display_phone_number: '992900000001', phone_number_id: PHONE_ID },
            contacts: [{ profile: { name: 'Фарида' }, wa_id: from }],
            messages: [
              {
                from,
                id,
                timestamp: String(Math.floor(Date.now() / 1000)),
                type: 'text',
                text: { body: text },
              },
            ],
          },
        },
      ],
    },
  ],
});

const waStatus = (id: string, status: string) => ({
  object: 'whatsapp_business_account',
  entry: [
    {
      id: WABA_ID,
      changes: [
        {
          field: 'messages',
          value: {
            messaging_product: 'whatsapp',
            metadata: { phone_number_id: PHONE_ID },
            statuses: [
              {
                id,
                status,
                timestamp: String(Math.floor(Date.now() / 1000)),
                recipient_id: CUSTOMER_WA,
              },
            ],
          },
        },
      ],
    },
  ],
});

const messaging = (object: 'instagram' | 'page', entryId: string, items: unknown[]) => ({
  object,
  entry: [{ id: entryId, time: Date.now(), messaging: items }],
});

describe('Meta channels: WhatsApp, Instagram, Messenger (e2e)', () => {
  const meta = new MetaMock();
  let app: INestApplication;
  let worker: INestApplicationContext;
  let workers: RunningWorkers;
  let a: AuthSession;
  let b: AuthSession;
  let wa: ChannelItem;
  let ig: ChannelItem;
  let fb: ChannelItem;
  let waConversation: string;
  const http = () => request(app.getHttpServer());

  /** POST a webhook exactly as Meta would: raw JSON bytes and their signature. */
  const deliver = (product: string, payload: unknown, secret = APP_SECRET) => {
    const raw = JSON.stringify(payload);
    return http()
      .post(`/webhooks/meta/${product}`)
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', signMetaBody(raw, secret))
      .send(raw);
  };

  const messages = async (conversationId: string) =>
    (
      await http()
        .get(`/api/v1/conversations/${conversationId}/messages`)
        .set(bearer(a))
        .expect(200)
    ).body as MessagePage;

  const conversationFor = (channelId: string) =>
    waitFor(async () => {
      const page = (await http().get('/api/v1/conversations').set(bearer(a)).expect(200))
        .body as ConversationPage;
      return page.items.find((c) => c.channel.id === channelId) ?? null;
    });

  const waitStatus = (conversationId: string, messageId: string, status: string) =>
    waitFor(async () => {
      const m = (await messages(conversationId)).items.find((x) => x.id === messageId);
      return m?.deliveryStatus === status ? m : null;
    }, 15_000);

  const prisma = () => app.get(PrismaService);

  beforeAll(async () => {
    const url = await meta.start();
    Object.assign(process.env, {
      META_GRAPH_URL: url,
      INSTAGRAM_GRAPH_URL: url,
      INSTAGRAM_API_URL: url,
      META_APP_ID: APP_ID,
      META_APP_SECRET: APP_SECRET,
      META_VERIFY_TOKEN: VERIFY_TOKEN,
      META_WA_CONFIG_ID: '777000111',
      INSTAGRAM_APP_ID: IG_APP_ID,
      INSTAGRAM_APP_SECRET: IG_SECRET,
      PUBLIC_API_URL: 'https://api.e2e.example.test',
      PUBLIC_WEB_URL: WEB,
    });
    meta.templates = [
      {
        id: '594425479261501',
        name: 'order_ready',
        language: 'ru',
        category: 'UTILITY',
        status: 'APPROVED',
        components: [{ type: 'BODY', text: 'Ваш заказ {{1}} готов.' }],
      },
      {
        id: '594425479261502',
        name: 'promo_new_year',
        language: 'ru',
        category: 'MARKETING',
        status: 'PENDING',
        components: [{ type: 'BODY', text: 'Скидки до 31 декабря!' }],
      },
    ];
    meta.pages = [
      {
        id: PAGE_ID,
        name: 'Бахор Мебель',
        access_token: 'page-token-1',
        tasks: ['MANAGE', 'MESSAGING'],
      },
      {
        id: '110000000000043',
        name: 'Другая страница',
        access_token: 'page-token-2',
        tasks: ['MESSAGING'],
      },
    ];
    app = await createTestApp();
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
    await meta.stop();
  });

  it('tells the web app which Meta channels are configured', async () => {
    const res = await http().get('/api/v1/channels/meta/config').set(bearer(a)).expect(200);
    expect(res.body as MetaChannelsConfig).toEqual({
      whatsapp: { appId: APP_ID, configId: '777000111', graphVersion: 'v25.0' },
      instagram: true,
      messenger: true,
    });
  });

  it('answers the Meta subscription check only with the right verify token', async () => {
    await http()
      .get('/webhooks/meta/whatsapp')
      .query({
        'hub.mode': 'subscribe',
        'hub.verify_token': VERIFY_TOKEN,
        'hub.challenge': '1158201444',
      })
      .expect(200)
      .expect('1158201444');
    await http()
      .get('/webhooks/meta/instagram')
      .query({ 'hub.mode': 'subscribe', 'hub.verify_token': 'wrong', 'hub.challenge': '1' })
      .expect(403);
    await http().get('/webhooks/meta/tiktok').query({ 'hub.mode': 'subscribe' }).expect(404);
  });

  it('rejects unsigned, wrongly signed and re-serialized webhooks', async () => {
    const raw = JSON.stringify(waMessage('wamid.x', 'x'));
    await http()
      .post('/webhooks/meta/whatsapp')
      .set('Content-Type', 'application/json')
      .send(raw)
      .expect(401);
    await deliver('whatsapp', waMessage('wamid.x', 'x'), 'not-the-app-secret-at-all').expect(401);
    await http()
      .post('/webhooks/meta/whatsapp')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', signMetaBody(raw, APP_SECRET))
      .send(JSON.stringify(JSON.parse(raw), null, 2))
      .expect(401);
  });

  it('connects WhatsApp from Embedded Signup: code exchange, webhook subscription, number registration, templates', async () => {
    await http()
      .post('/api/v1/channels/whatsapp')
      .set(bearer(a))
      .send({ code: 'expired-code-xyz', wabaId: WABA_ID, phoneNumberId: PHONE_ID })
      .expect(422)
      .expect((r) => expect(r.body.error.code).toBe('CHANNEL_TOKEN_INVALID'));

    const res = await http()
      .post('/api/v1/channels/whatsapp')
      .set(bearer(a))
      .send({ code: 'good-code-123456', wabaId: WABA_ID, phoneNumberId: PHONE_ID })
      .expect(201);
    wa = res.body as ChannelItem;
    expect(wa).toMatchObject({
      type: 'whatsapp',
      mode: 'cloud',
      externalId: PHONE_ID,
      name: 'Бахор Мебель · +992 90 000 0001',
      status: 'active',
    });
    expect(meta.callsTo('POST', new RegExp(`/${WABA_ID}/subscribed_apps$`))[0]?.token).toBe(
      'token-for-good-code-123456',
    );
    const register = meta.callsTo('POST', new RegExp(`/${PHONE_ID}/register$`))[0]!;
    expect(register.body).toMatchObject({ messaging_product: 'whatsapp' });
    expect(register.body.pin).toMatch(/^\d{6}$/);

    const row = await prisma().withTenant(a.tenant.id, (tx) =>
      tx.channel.findUniqueOrThrow({ where: { id: wa.id } }),
    );
    const stored = Buffer.from(row.credentials!);
    expect(stored.includes(Buffer.from('token-for-good-code-123456'))).toBe(false);
    expect(stored.includes(Buffer.from(String(register.body.pin)))).toBe(false);

    const templates = (
      await http().get(`/api/v1/channels/${wa.id}/wa-templates`).set(bearer(a)).expect(200)
    ).body as WaTemplateItem[];
    expect(templates.map((t) => [t.name, t.status, t.paramCount])).toEqual([
      ['order_ready', 'approved', 1],
      ['promo_new_year', 'pending', 0],
    ]);

    // The same number cannot be connected by another company; their templates are not visible.
    await http()
      .post('/api/v1/channels/whatsapp')
      .set(bearer(b))
      .send({ code: 'good-code-other', wabaId: WABA_ID, phoneNumberId: PHONE_ID })
      .expect(409);
    await http().get(`/api/v1/channels/${wa.id}/wa-templates`).set(bearer(b)).expect(404);
    await http().post(`/api/v1/channels/${wa.id}/wa-templates/sync`).set(bearer(b)).expect(404);
  });

  it('stores an incoming WhatsApp message once, even when Meta delivers it twice', async () => {
    const payload = waMessage('wamid.in.1', 'Салом! Диван есть?');
    await deliver('whatsapp', payload).expect(200).expect('EVENT_RECEIVED');
    await deliver('whatsapp', payload).expect(200);
    const conversation = await conversationFor(wa.id);
    waConversation = conversation.id;
    expect(conversation).toMatchObject({
      contact: { name: 'Фарида' },
      lastMessage: { text: 'Салом! Диван есть?', direction: 'in' },
    });
    await new Promise((r) => setTimeout(r, 500));
    expect((await messages(waConversation)).items).toHaveLength(1);
  });

  it('sends an operator reply through WhatsApp and moves it forward on delivery receipts', async () => {
    meta.once(/POST \/v[\d.]+\/\d+\/messages/, 400, {
      error: { message: '(#130429) Rate limit hit', code: 130429 },
    });
    const sent = (
      await http()
        .post(`/api/v1/conversations/${waConversation}/messages`)
        .set(bearer(a))
        .send({ text: 'Да, есть. Доставка завтра.' })
        .expect(201)
    ).body as MessageItem;
    await waitStatus(waConversation, sent.id, 'sent');
    const calls = meta.callsTo('POST', new RegExp(`/${PHONE_ID}/messages$`));
    expect(calls).toHaveLength(2); // the first answered 130429, the retry went through
    expect(calls[1]!.at - calls[0]!.at).toBeGreaterThanOrEqual(1_900);
    expect(calls[1]).toMatchObject({
      token: 'token-for-good-code-123456',
      body: { to: CUSTOMER_WA, type: 'text', text: { body: 'Да, есть. Доставка завтра.' } },
    });

    const row = await prisma().withTenant(a.tenant.id, (tx) =>
      tx.message.findUniqueOrThrow({ where: { id: sent.id } }),
    );
    await deliver('whatsapp', waStatus(row.externalMessageId!, 'read')).expect(200);
    await waitStatus(waConversation, sent.id, 'read');
    // A late "delivered" never moves it back.
    await deliver('whatsapp', waStatus(row.externalMessageId!, 'delivered')).expect(200);
    await new Promise((r) => setTimeout(r, 500));
    expect(
      (await messages(waConversation)).items.find((m) => m.id === sent.id)?.deliveryStatus,
    ).toBe('read');
  }, 30_000);

  it('after 24 hours WhatsApp takes only an approved template', async () => {
    await prisma().withTenant(a.tenant.id, (tx) =>
      tx.conversation.update({
        where: { id: waConversation },
        data: { lastCustomerMsgAt: new Date(Date.now() - 30 * 3_600_000) },
      }),
    );
    const detail = (
      await http().get(`/api/v1/conversations/${waConversation}`).set(bearer(a)).expect(200)
    ).body as ConversationDetail;
    expect(detail).toMatchObject({ canReply: false, needsTemplate: true, humanAgentWindow: false });

    await http()
      .post(`/api/v1/conversations/${waConversation}/messages`)
      .set(bearer(a))
      .send({ text: 'Вы ещё тут?' })
      .expect(409)
      .expect((r) => expect(r.body.error.code).toBe('TEMPLATE_REQUIRED'));

    const templates = (await http().get(`/api/v1/channels/${wa.id}/wa-templates`).set(bearer(a)))
      .body as WaTemplateItem[];
    const approved = templates.find((t) => t.name === 'order_ready')!;
    const pending = templates.find((t) => t.name === 'promo_new_year')!;
    await http()
      .post(`/api/v1/conversations/${waConversation}/messages`)
      .set(bearer(a))
      .send({ template: { templateId: approved.id, params: [] } })
      .expect(422);
    await http()
      .post(`/api/v1/conversations/${waConversation}/messages`)
      .set(bearer(a))
      .send({ template: { templateId: pending.id, params: [] } })
      .expect(409);

    const sent = (
      await http()
        .post(`/api/v1/conversations/${waConversation}/messages`)
        .set(bearer(a))
        .send({ template: { templateId: approved.id, params: ['1234'] } })
        .expect(201)
    ).body as MessageItem;
    expect(sent).toMatchObject({
      text: 'Ваш заказ 1234 готов.',
      template: { name: 'order_ready', language: 'ru' },
    });
    await waitStatus(waConversation, sent.id, 'sent');
    expect(meta.callsTo('POST', new RegExp(`/${PHONE_ID}/messages$`)).at(-1)!.body).toMatchObject({
      type: 'template',
      template: {
        name: 'order_ready',
        language: { code: 'ru' },
        components: [{ type: 'body', parameters: [{ type: 'text', text: '1234' }] }],
      },
    });
  });

  it('updates a template when Meta reviews it', async () => {
    await deliver('whatsapp', {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: WABA_ID,
          changes: [
            {
              field: 'message_template_status_update',
              value: {
                event: 'APPROVED',
                message_template_id: 594425479261502,
                message_template_name: 'promo_new_year',
              },
            },
          ],
        },
      ],
    }).expect(200);
    await waitFor(async () => {
      const list = (await http().get(`/api/v1/channels/${wa.id}/wa-templates`).set(bearer(a)))
        .body as WaTemplateItem[];
      return list.find((t) => t.name === 'promo_new_year')?.status === 'approved';
    });
  });

  it('connects Instagram through Instagram Login with a single-use state', async () => {
    const start = (
      await http().get('/api/v1/channels/instagram/oauth-url').set(bearer(a)).expect(200)
    ).body as OAuthStart;
    const url = new URL(start.url);
    expect(url.origin + url.pathname).toBe('https://www.instagram.com/oauth/authorize');
    expect(url.searchParams.get('client_id')).toBe(IG_APP_ID);
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://api.e2e.example.test/oauth/instagram/callback',
    );
    expect(url.searchParams.get('scope')).toBe(
      'instagram_business_basic,instagram_business_manage_messages',
    );
    const state = url.searchParams.get('state')!;

    const res = await http()
      .get('/oauth/instagram/callback')
      .query({ code: 'ig-good-code#_', state })
      .expect(302);
    const back = new URL(res.headers.location as string);
    expect(back.origin + back.pathname).toBe(`${WEB}/channels/instagram`);
    const channelId = back.searchParams.get('connected')!;
    expect(channelId).toBeTruthy();

    const subscribe = meta.callsTo('POST', /\/me\/subscribed_apps$/)[0]!;
    expect(subscribe).toMatchObject({
      token: 'ig-long-token',
      query: { subscribed_fields: 'messages,messaging_postbacks,messaging_seen' },
    });
    const channels = (await http().get('/api/v1/channels').set(bearer(a))).body as ChannelItem[];
    ig = channels.find((c) => c.id === channelId)!;
    expect(ig).toMatchObject({
      type: 'instagram',
      externalId: IG_ID,
      name: '@bahor_mebel',
      status: 'active',
    });
    const row = await prisma().withTenant(a.tenant.id, (tx) =>
      tx.channel.findUniqueOrThrow({ where: { id: ig.id } }),
    );
    expect(row.tokenExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 59 * 86_400_000);

    // The state cannot be used twice; a missing state never connects anything.
    const again = await http()
      .get('/oauth/instagram/callback')
      .query({ code: 'ig-good-code', state })
      .expect(302);
    expect(new URL(again.headers.location as string).searchParams.get('error')).toBe('expired');
    const denied = await http()
      .get('/oauth/instagram/callback')
      .query({ error: 'access_denied' })
      .expect(302);
    expect(new URL(denied.headers.location as string).searchParams.get('error')).toBe('expired');
  });

  it('Instagram: customer message, echo from the Instagram app, reply with the account token', async () => {
    await deliver(
      'instagram',
      messaging('instagram', IG_ID, [
        {
          sender: { id: CUSTOMER_IG },
          recipient: { id: IG_ID },
          timestamp: Date.now(),
          message: { mid: 'ig.mid.1', text: 'Есть доставка в Худжанд?' },
        },
      ]),
      IG_SECRET,
    ).expect(200);
    const conversation = await conversationFor(ig.id);
    await deliver(
      'instagram',
      messaging('instagram', IG_ID, [
        {
          sender: { id: IG_ID },
          recipient: { id: CUSTOMER_IG },
          timestamp: Date.now(),
          message: { mid: 'ig.mid.echo', text: 'Да, 2 дня', is_echo: true },
        },
      ]),
      IG_SECRET,
    ).expect(200);
    await waitFor(async () => (await messages(conversation.id)).items.length === 2);
    const echo = (await messages(conversation.id)).items[1]!;
    expect(echo).toMatchObject({ direction: 'out', senderType: 'operator', text: 'Да, 2 дня' });

    const sent = (
      await http()
        .post(`/api/v1/conversations/${conversation.id}/messages`)
        .set(bearer(a))
        .send({ text: 'Спасибо за вопрос!' })
        .expect(201)
    ).body as MessageItem;
    await waitStatus(conversation.id, sent.id, 'sent');
    expect(meta.callsTo('POST', new RegExp(`/${IG_ID}/messages$`)).at(-1)).toMatchObject({
      token: 'ig-long-token',
      body: {
        recipient: { id: CUSTOMER_IG },
        messaging_type: 'RESPONSE',
        message: { text: 'Спасибо за вопрос!' },
      },
    });
  });

  it('refreshes Instagram tokens that expire within 10 days', async () => {
    await prisma().withTenant(a.tenant.id, (tx) =>
      tx.channel.update({
        where: { id: ig.id },
        data: {
          tokenExpiresAt: new Date(Date.now() + 5 * 86_400_000),
          connectedAt: new Date(Date.now() - 2 * 86_400_000),
        },
      }),
    );
    const refreshed = await worker.get(MaintenanceService).refreshInstagramTokens();
    expect(refreshed).toBeGreaterThanOrEqual(1);
    expect(meta.callsTo('GET', /^\/refresh_access_token$/).at(-1)?.query).toMatchObject({
      grant_type: 'ig_refresh_token',
      access_token: 'ig-long-token',
    });
    const row = await prisma().withTenant(a.tenant.id, (tx) =>
      tx.channel.findUniqueOrThrow({ where: { id: ig.id } }),
    );
    expect(row.tokenExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 59 * 86_400_000);
  });

  it('connects a Facebook page for Messenger: login, page choice, page subscription', async () => {
    const start = (
      await http().get('/api/v1/channels/messenger/oauth-url').set(bearer(a)).expect(200)
    ).body as OAuthStart;
    const url = new URL(start.url);
    expect(url.origin + url.pathname).toBe('https://www.facebook.com/v25.0/dialog/oauth');
    expect(url.searchParams.get('scope')).toBe(
      'pages_show_list,pages_manage_metadata,pages_messaging',
    );

    const res = await http()
      .get('/oauth/facebook/callback')
      .query({ code: 'good-fb-code', state: url.searchParams.get('state') })
      .expect(302);
    const back = new URL(res.headers.location as string);
    expect(back.pathname).toBe('/channels/messenger');
    const selection = back.searchParams.get('selection')!;
    expect(JSON.stringify(res.headers)).not.toContain('page-token');

    // Another company cannot use this login's pages.
    await http()
      .get('/api/v1/channels/messenger/pages')
      .query({ selection })
      .set(bearer(b))
      .expect(410);
    const pages = (
      await http()
        .get('/api/v1/channels/messenger/pages')
        .query({ selection })
        .set(bearer(a))
        .expect(200)
    ).body as MessengerPageOption[];
    expect(pages).toEqual([
      { id: PAGE_ID, name: 'Бахор Мебель', connected: false },
      { id: '110000000000043', name: 'Другая страница', connected: false },
    ]);
    expect(JSON.stringify(pages)).not.toContain('page-token');

    fb = (
      await http()
        .post('/api/v1/channels/messenger')
        .set(bearer(a))
        .send({ selection, pageId: PAGE_ID })
        .expect(201)
    ).body as ChannelItem;
    expect(fb).toMatchObject({ type: 'messenger', externalId: PAGE_ID, name: 'Бахор Мебель' });
    expect(meta.callsTo('POST', new RegExp(`/${PAGE_ID}/subscribed_apps$`))[0]).toMatchObject({
      token: 'page-token-1',
      query: {
        subscribed_fields:
          'messages,messaging_postbacks,message_deliveries,message_reads,message_echoes',
      },
    });
    // The selection is used up.
    await http()
      .post('/api/v1/channels/messenger')
      .set(bearer(a))
      .send({ selection, pageId: PAGE_ID })
      .expect(410);
  });

  it('Messenger: operator replies after 24 hours carry HUMAN_AGENT, read receipts mark messages read', async () => {
    await deliver(
      'messenger',
      messaging('page', PAGE_ID, [
        {
          sender: { id: CUSTOMER_FB },
          recipient: { id: PAGE_ID },
          timestamp: Date.now(),
          message: { mid: 'm_in_1', text: 'Вы работаете в субботу?' },
        },
      ]),
    ).expect(200);
    const conversation = await conversationFor(fb.id);
    await prisma().withTenant(a.tenant.id, (tx) =>
      tx.conversation.update({
        where: { id: conversation.id },
        data: { lastCustomerMsgAt: new Date(Date.now() - 48 * 3_600_000) },
      }),
    );
    const detail = (await http().get(`/api/v1/conversations/${conversation.id}`).set(bearer(a)))
      .body as ConversationDetail;
    expect(detail).toMatchObject({ canReply: true, humanAgentWindow: true, needsTemplate: false });

    const sent = (
      await http()
        .post(`/api/v1/conversations/${conversation.id}/messages`)
        .set(bearer(a))
        .send({ text: 'Да, до 18:00' })
        .expect(201)
    ).body as MessageItem;
    await waitStatus(conversation.id, sent.id, 'sent');
    expect(meta.callsTo('POST', new RegExp(`/${PAGE_ID}/messages$`)).at(-1)).toMatchObject({
      token: 'page-token-1',
      body: { recipient: { id: CUSTOMER_FB }, messaging_type: 'MESSAGE_TAG', tag: 'HUMAN_AGENT' },
    });

    await deliver(
      'messenger',
      messaging('page', PAGE_ID, [
        {
          sender: { id: CUSTOMER_FB },
          recipient: { id: PAGE_ID },
          timestamp: Date.now(),
          read: { watermark: Date.now() + 1000 },
        },
      ]),
    ).expect(200);
    await waitStatus(conversation.id, sent.id, 'read');
  });

  it('disconnecting a Messenger page unsubscribes it on Meta and stops sending', async () => {
    await http().delete(`/api/v1/channels/${fb.id}`).set(bearer(a)).expect(200);
    expect(meta.callsTo('DELETE', new RegExp(`/${PAGE_ID}/subscribed_apps$`))).toHaveLength(1);
    const row = await prisma().withTenant(a.tenant.id, (tx) =>
      tx.channel.findUniqueOrThrow({ where: { id: fb.id } }),
    );
    expect(row).toMatchObject({ status: 'disconnected', credentials: null });
  });
});
