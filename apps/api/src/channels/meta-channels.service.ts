import { randomBytes, randomInt } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  type ChannelItem,
  type ChannelType,
  type ConnectWhatsAppInput,
  type MessengerPageOption,
  type MetaChannelsConfig,
  type OAuthStart,
  type WaTemplateItem,
  WS_EVENTS,
} from '@javob/shared';
import { type Redis } from 'ioredis';
import { type AuthContext } from '../auth/auth-context';
import { writeAudit } from '../audit/audit';
import { assertPlanAllows } from '../team/plan-limits';
import { apiError, isUniqueViolation, notFound } from '../common/errors';
import { isUuid, uuidv7 } from '../common/uuid7';
import { ENV } from '../config/config.module';
import { type Env } from '../config/env';
import { SecretsCryptoService } from '../crypto/secrets-crypto.service';
import { type Channel, type Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimePublisher } from '../realtime/realtime.publisher';
import { REDIS } from '../redis/redis.module';
import { WebhookEventsRepository } from '../webhooks/webhook-events.repository';
import { MetaApiError, MetaGraphApi } from './adapters/meta/graph-api';
import { templateStatus } from './adapters/whatsapp/whatsapp.normalize';
import { ChannelCredentials } from './channel-credentials';
import { toChannelItem } from './channel.mapper';
import { toWaTemplateItem } from './wa-templates';

/** OAuth `state` and the Messenger page list live this long (seconds). */
export const OAUTH_TTL_SEC = 600;
const stateKey = (token: string) => `oauth:state:${token}`;
const pagesKey = (token: string) => `oauth:fbpages:${token}`;

export const INSTAGRAM_SCOPES = ['instagram_business_basic', 'instagram_business_manage_messages'];
export const INSTAGRAM_WEBHOOK_FIELDS = ['messages', 'messaging_postbacks', 'messaging_seen'];
export const MESSENGER_SCOPES = ['pages_show_list', 'pages_manage_metadata', 'pages_messaging'];
export const MESSENGER_WEBHOOK_FIELDS = [
  'messages',
  'messaging_postbacks',
  'message_deliveries',
  'message_reads',
  'message_echoes',
];

type Provider = 'instagram' | 'messenger';
interface OAuthState {
  provider: Provider;
  tenantId: string;
  userId: string;
}
interface PageSelection {
  tenantId: string;
  userId: string;
  pages: { id: string; name: string; token: string }[];
}

/**
 * Connecting WhatsApp (Embedded Signup), Instagram (Instagram Login) and Messenger (Facebook Login
 * for Business), plus WhatsApp templates. All Meta calls happen on the server; tokens go straight
 * into encrypted channel credentials and are never returned or logged.
 */
@Injectable()
export class MetaChannelsService {
  private readonly logger = new Logger(MetaChannelsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly graph: MetaGraphApi,
    private readonly credentials: ChannelCredentials,
    private readonly crypto: SecretsCryptoService,
    private readonly realtime: RealtimePublisher,
    private readonly events: WebhookEventsRepository,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV)
    private readonly env: Pick<
      Env,
      | 'META_APP_ID'
      | 'META_APP_SECRET'
      | 'META_WA_CONFIG_ID'
      | 'META_FB_LOGIN_CONFIG_ID'
      | 'META_GRAPH_VERSION'
      | 'INSTAGRAM_APP_ID'
      | 'INSTAGRAM_APP_SECRET'
      | 'PUBLIC_API_URL'
      | 'PUBLIC_WEB_URL'
    >,
  ) {}

  config(): MetaChannelsConfig {
    const { META_APP_ID, META_APP_SECRET, META_WA_CONFIG_ID } = this.env;
    return {
      whatsapp:
        META_APP_ID && META_APP_SECRET && META_WA_CONFIG_ID
          ? {
              appId: META_APP_ID,
              configId: META_WA_CONFIG_ID,
              graphVersion: this.env.META_GRAPH_VERSION,
            }
          : null,
      instagram: Boolean(this.env.INSTAGRAM_APP_ID && this.env.INSTAGRAM_APP_SECRET),
      messenger: Boolean(META_APP_ID && META_APP_SECRET),
    };
  }

  // ---------------------------------------------------------------- WhatsApp

  /**
   * Embedded Signup finished in the browser: exchange the code for the customer's business token,
   * check the number with it, subscribe our app to the WABA's webhooks, register the number for
   * Cloud API with a random 2-step PIN (stored encrypted), save the channel.
   */
  async connectWhatsApp(auth: AuthContext, input: ConnectWhatsAppInput): Promise<ChannelItem> {
    const wa = this.config().whatsapp;
    if (!wa) throw notConfigured('WhatsApp');

    let token: string;
    try {
      const res = await this.graph.request<{ access_token?: string }>(
        'facebook',
        'oauth/access_token',
        {
          query: {
            client_id: this.env.META_APP_ID,
            client_secret: this.env.META_APP_SECRET,
            code: input.code,
          },
        },
      );
      if (!res.access_token) throw new MetaApiError(400, undefined, undefined, 'no access_token');
      token = res.access_token;
    } catch (error) {
      throw this.metaError(
        error,
        'Meta не приняла код подключения. Пройдите подключение ещё раз.',
        true,
      );
    }

    let phone: { display_phone_number?: string; verified_name?: string };
    try {
      phone = await this.graph.request('facebook', input.phoneNumberId, {
        token,
        query: { fields: 'display_phone_number,verified_name' },
      });
    } catch (error) {
      throw this.metaError(error, 'Номер не найден в подключённом аккаунте WhatsApp.', true);
    }
    try {
      await this.graph.request('facebook', `${input.wabaId}/subscribed_apps`, {
        method: 'POST',
        token,
      });
    } catch (error) {
      throw this.metaError(error, 'Meta не подписала Javob на сообщения этого аккаунта WhatsApp.');
    }
    const pin = String(randomInt(0, 1_000_000)).padStart(6, '0');
    try {
      await this.graph.request('facebook', `${input.phoneNumberId}/register`, {
        method: 'POST',
        token,
        body: { messaging_product: 'whatsapp', pin },
      });
    } catch (error) {
      if (
        error instanceof MetaApiError &&
        error.code !== undefined &&
        [133005, 133006].includes(error.code)
      ) {
        throw apiError(
          HttpStatus.CONFLICT,
          'CONFLICT',
          'У номера уже включена двухэтапная проверка с другим PIN. Отключите её в WhatsApp Manager и подключите номер снова.',
        );
      }
      throw this.metaError(error, 'Meta не зарегистрировала номер для Cloud API.');
    }

    const display = [phone.verified_name, phone.display_phone_number].filter(Boolean).join(' · ');
    const channel = await this.saveChannel(auth, {
      type: 'whatsapp',
      externalId: input.phoneNumberId,
      name: display || `WhatsApp ${input.phoneNumberId}`,
      secret: { accessToken: token, wabaId: input.wabaId, pin },
      tokenExpiresAt: null,
    });
    await this.syncWaTemplates(auth, channel.id).catch((error: unknown) =>
      this.logger.warn(`Template sync after connect failed: ${String(error)}`),
    );
    return channel;
  }

  async listWaTemplates(auth: AuthContext, channelId: string): Promise<WaTemplateItem[]> {
    await this.findChannel(auth, channelId, 'whatsapp');
    const rows = await this.prisma.withTenant(auth.tenantId, (tx) =>
      tx.waTemplate.findMany({
        where: { tenantId: auth.tenantId, channelId },
        orderBy: [{ name: 'asc' }, { language: 'asc' }],
      }),
    );
    return rows.map(toWaTemplateItem);
  }

  /** Copies the WABA's message templates (created and reviewed in WhatsApp Manager) into wa_templates. */
  async syncWaTemplates(auth: AuthContext, channelId: string): Promise<WaTemplateItem[]> {
    const channel = await this.findChannel(auth, channelId, 'whatsapp');
    const creds = this.credentials.open(channel.id, channel.credentials);
    const token = typeof creds?.accessToken === 'string' ? creds.accessToken : null;
    const wabaId = typeof creds?.wabaId === 'string' ? creds.wabaId : null;
    if (!token || !wabaId) {
      throw apiError(HttpStatus.CONFLICT, 'CHANNEL_DISCONNECTED', 'Channel is disconnected');
    }
    type Remote = {
      id: string;
      name: string;
      language: string;
      category?: string;
      status?: string;
      components?: unknown;
    };
    const remote: Remote[] = [];
    let after: string | undefined;
    try {
      for (let page = 0; page < 10; page++) {
        const res = await this.graph.request<{
          data?: Remote[];
          paging?: { cursors?: { after?: string }; next?: string };
        }>('facebook', `${wabaId}/message_templates`, {
          token,
          query: { fields: 'id,name,language,category,status,components', limit: 100, after },
        });
        remote.push(...(res.data ?? []));
        after = res.paging?.next ? res.paging.cursors?.after : undefined;
        if (!after) break;
      }
    } catch (error) {
      throw this.metaError(error, 'Не удалось получить шаблоны из WhatsApp Manager.');
    }
    await this.prisma.withTenant(auth.tenantId, async (tx) => {
      for (const t of remote) {
        const data = {
          category: (t.category ?? 'UTILITY').toLowerCase(),
          components: (t.components ?? []) as Prisma.InputJsonValue,
          status: templateStatus(t.status ?? 'PENDING'),
          metaTemplateId: t.id,
        };
        await tx.waTemplate.upsert({
          where: { channelId_name_language: { channelId, name: t.name, language: t.language } },
          create: {
            tenantId: auth.tenantId,
            channelId,
            name: t.name,
            language: t.language,
            ...data,
          },
          update: data,
        });
      }
      // Templates deleted in WhatsApp Manager disappear here too.
      await tx.waTemplate.deleteMany({
        where: {
          tenantId: auth.tenantId,
          channelId,
          NOT: { metaTemplateId: { in: remote.map((t) => t.id) } },
        },
      });
    });
    return this.listWaTemplates(auth, channelId);
  }

  // ---------------------------------------------------------------- Instagram

  async startInstagram(auth: AuthContext): Promise<OAuthStart> {
    if (!this.config().instagram) throw notConfigured('Instagram');
    const state = await this.newState({
      provider: 'instagram',
      tenantId: auth.tenantId,
      userId: auth.userId,
    });
    const url = new URL('https://www.instagram.com/oauth/authorize');
    url.searchParams.set('client_id', this.env.INSTAGRAM_APP_ID!);
    url.searchParams.set('redirect_uri', this.callbackUrl('instagram'));
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', INSTAGRAM_SCOPES.join(','));
    url.searchParams.set('state', state);
    return { url: url.toString(), expiresAt: expiresAt() };
  }

  /** Returns the web address to send the browser to (always the Instagram channel screen). */
  async instagramCallback(query: Record<string, unknown>): Promise<string> {
    const back = (params: Record<string, string>) => this.webUrl('/channels/instagram', params);
    const state = await this.takeState(query.state, 'instagram');
    if (!state) return back({ error: 'expired' });
    if (typeof query.error === 'string' || typeof query.code !== 'string')
      return back({ error: 'denied' });
    const auth = { tenantId: state.tenantId, userId: state.userId };
    try {
      // Instagram appends "#_" to the code in some redirects.
      const code = query.code.replace(/#_$/, '');
      const short = await this.graph.request<{
        access_token?: string;
        user_id?: string | number;
        data?: { access_token?: string; user_id?: string | number }[];
      }>('instagram-oauth', 'oauth/access_token', {
        method: 'POST',
        form: {
          client_id: this.env.INSTAGRAM_APP_ID!,
          client_secret: this.env.INSTAGRAM_APP_SECRET!,
          grant_type: 'authorization_code',
          redirect_uri: this.callbackUrl('instagram'),
          code,
        },
      });
      const shortToken = short.access_token ?? short.data?.[0]?.access_token;
      if (!shortToken) return back({ error: 'token' });

      const long = await this.graph.request<{ access_token?: string; expires_in?: number }>(
        'instagram',
        'access_token',
        {
          versioned: false,
          query: {
            grant_type: 'ig_exchange_token',
            client_secret: this.env.INSTAGRAM_APP_SECRET!,
            access_token: shortToken,
          },
        },
      );
      if (!long.access_token) return back({ error: 'token' });
      const token = long.access_token;

      const me = await this.graph.request<{
        user_id?: string | number;
        id?: string;
        username?: string;
      }>('instagram', 'me', { token, query: { fields: 'user_id,username' } });
      // user_id is the professional account id that webhooks use as entry.id. Prefer /me (a
      // string): the code exchange returns it as a JSON number, which can lose precision.
      const accountId = String(me.user_id ?? short.user_id ?? me.id ?? '');
      if (!accountId) return back({ error: 'token' });

      await this.graph.request('instagram', 'me/subscribed_apps', {
        method: 'POST',
        token,
        query: { subscribed_fields: INSTAGRAM_WEBHOOK_FIELDS.join(',') },
      });

      const channel = await this.saveChannel(auth, {
        type: 'instagram',
        externalId: accountId,
        name: me.username ? `@${me.username}` : `Instagram ${accountId}`,
        secret: { accessToken: token },
        tokenExpiresAt: new Date(Date.now() + (long.expires_in ?? 60 * 86_400) * 1000),
      });
      return back({ connected: channel.id });
    } catch (error) {
      this.logger.warn(`Instagram connect failed: ${describe(error)}`);
      return back({ error: isConflict(error) ? 'taken' : 'meta' });
    }
  }

  /**
   * Long-lived Instagram tokens live 60 days and can be refreshed once they are 24 hours old.
   * Called daily by the maintenance queue for channels with less than 10 days left.
   */
  async refreshInstagramToken(tenantId: string, channelId: string): Promise<boolean> {
    const channel = await this.prisma.withTenant(tenantId, (tx) =>
      tx.channel.findFirst({ where: { id: channelId, tenantId, type: 'instagram' } }),
    );
    const creds = channel ? this.credentials.open(channel.id, channel.credentials) : null;
    if (!channel || typeof creds?.accessToken !== 'string') return false;
    try {
      const res = await this.graph.request<{ access_token?: string; expires_in?: number }>(
        'instagram',
        'refresh_access_token',
        {
          versioned: false,
          query: { grant_type: 'ig_refresh_token', access_token: creds.accessToken },
        },
      );
      if (!res.access_token) throw new Error('no access_token');
      const sealed = this.credentials.seal(channel.id, { ...creds, accessToken: res.access_token });
      await this.prisma.withTenant(tenantId, (tx) =>
        tx.channel.update({
          where: { id: channel.id },
          data: {
            ...sealed,
            tokenExpiresAt: new Date(Date.now() + (res.expires_in ?? 60 * 86_400) * 1000),
          },
        }),
      );
      return true;
    } catch (error) {
      this.logger.warn(`Instagram token refresh failed for ${channel.id}: ${describe(error)}`);
      if (error instanceof MetaApiError && (error.code === 190 || error.status === 400)) {
        const lastError = 'Доступ к Instagram истёк. Подключите аккаунт заново.';
        await this.prisma.withTenant(tenantId, (tx) =>
          tx.channel.update({ where: { id: channel.id }, data: { status: 'error', lastError } }),
        );
        await this.realtime.publish(tenantId, WS_EVENTS.channelStatus, {
          id: channel.id,
          status: 'error',
          lastError,
        });
      }
      return false;
    }
  }

  // ---------------------------------------------------------------- Messenger

  async startMessenger(auth: AuthContext): Promise<OAuthStart> {
    if (!this.config().messenger) throw notConfigured('Messenger');
    const state = await this.newState({
      provider: 'messenger',
      tenantId: auth.tenantId,
      userId: auth.userId,
    });
    const url = new URL(`https://www.facebook.com/${this.env.META_GRAPH_VERSION}/dialog/oauth`);
    url.searchParams.set('client_id', this.env.META_APP_ID!);
    url.searchParams.set('redirect_uri', this.callbackUrl('facebook'));
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('state', state);
    if (this.env.META_FB_LOGIN_CONFIG_ID)
      url.searchParams.set('config_id', this.env.META_FB_LOGIN_CONFIG_ID);
    else url.searchParams.set('scope', MESSENGER_SCOPES.join(','));
    return { url: url.toString(), expiresAt: expiresAt() };
  }

  /**
   * Facebook Login returned: exchange the code, get a long-lived user token and the pages the
   * user manages, keep them (encrypted, 10 minutes) for the page choice on the web screen.
   */
  async messengerCallback(query: Record<string, unknown>): Promise<string> {
    const back = (params: Record<string, string>) => this.webUrl('/channels/messenger', params);
    const state = await this.takeState(query.state, 'messenger');
    if (!state) return back({ error: 'expired' });
    if (typeof query.error === 'string' || typeof query.code !== 'string')
      return back({ error: 'denied' });
    try {
      const short = await this.graph.request<{ access_token?: string }>(
        'facebook',
        'oauth/access_token',
        {
          query: {
            client_id: this.env.META_APP_ID,
            client_secret: this.env.META_APP_SECRET,
            redirect_uri: this.callbackUrl('facebook'),
            code: query.code,
          },
        },
      );
      if (!short.access_token) return back({ error: 'token' });
      const long = await this.graph.request<{ access_token?: string }>(
        'facebook',
        'oauth/access_token',
        {
          query: {
            grant_type: 'fb_exchange_token',
            client_id: this.env.META_APP_ID,
            client_secret: this.env.META_APP_SECRET,
            fb_exchange_token: short.access_token,
          },
        },
      );
      const userToken = long.access_token ?? short.access_token;
      const accounts = await this.graph.request<{
        data?: { id?: string; name?: string; access_token?: string; tasks?: string[] }[];
      }>('facebook', 'me/accounts', {
        token: userToken,
        query: { fields: 'id,name,access_token,tasks', limit: 100 },
      });
      const pages = (accounts.data ?? [])
        .filter((p) => p.id && p.access_token)
        .filter((p) => !p.tasks || p.tasks.includes('MESSAGING') || p.tasks.includes('MANAGE'))
        .map((p) => ({ id: p.id!, name: p.name ?? p.id!, token: p.access_token! }));
      if (pages.length === 0) return back({ error: 'no_pages' });

      const selection = randomBytes(24).toString('base64url');
      const sealed = this.crypto.encryptJson(
        {
          tenantId: state.tenantId,
          userId: state.userId,
          pages,
        } satisfies PageSelection as unknown as Record<string, unknown>,
        `fbpages:${selection}`,
      );
      await this.redis.set(
        pagesKey(selection),
        Buffer.from(sealed.ciphertext).toString('base64'),
        'EX',
        OAUTH_TTL_SEC,
      );
      return back({ selection });
    } catch (error) {
      this.logger.warn(`Facebook login failed: ${describe(error)}`);
      return back({ error: 'meta' });
    }
  }

  async messengerPages(auth: AuthContext, selection: string): Promise<MessengerPageOption[]> {
    const data = await this.readSelection(auth, selection);
    const out: MessengerPageOption[] = [];
    for (const page of data.pages) {
      const existing = await this.events.channelByExternalId('messenger', page.id);
      out.push({
        id: page.id,
        name: page.name,
        connected: Boolean(existing && existing.status !== 'disconnected'),
      });
    }
    return out;
  }

  async connectMessengerPage(
    auth: AuthContext,
    selection: string,
    pageId: string,
  ): Promise<ChannelItem> {
    const data = await this.readSelection(auth, selection);
    const page = data.pages.find((p) => p.id === pageId);
    if (!page) throw notFound('Page not found');
    try {
      await this.graph.request('facebook', `${page.id}/subscribed_apps`, {
        method: 'POST',
        token: page.token,
        query: { subscribed_fields: MESSENGER_WEBHOOK_FIELDS.join(',') },
      });
    } catch (error) {
      throw this.metaError(error, 'Meta не подписала Javob на сообщения этой страницы.');
    }
    const channel = await this.saveChannel(auth, {
      type: 'messenger',
      externalId: page.id,
      name: page.name,
      secret: { pageToken: page.token },
      tokenExpiresAt: null,
    });
    await this.redis.del(pagesKey(selection));
    return channel;
  }

  /** Disconnect side effects on Meta's side (best effort; the channel is closed either way). */
  async releaseOnMeta(channel: Channel): Promise<void> {
    if (channel.type !== 'messenger' || !channel.credentials) return;
    try {
      const creds = this.credentials.open(channel.id, channel.credentials);
      if (typeof creds?.pageToken === 'string') {
        await this.graph.request('facebook', `${channel.externalId}/subscribed_apps`, {
          method: 'DELETE',
          token: creds.pageToken,
        });
      }
    } catch (error) {
      this.logger.warn(`Unsubscribing page ${channel.id} failed: ${describe(error)}`);
    }
  }

  // ---------------------------------------------------------------- helpers

  private async saveChannel(
    auth: { tenantId: string; userId: string },
    input: {
      type: ChannelType;
      externalId: string;
      name: string;
      secret: Record<string, unknown>;
      tokenExpiresAt: Date | null;
    },
  ): Promise<ChannelItem> {
    const existing = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const row = await tx.channel.findFirst({
        where: { tenantId: auth.tenantId, type: input.type, externalId: input.externalId },
        select: { id: true, status: true },
      });
      if (!row || row.status === 'disconnected') {
        await assertPlanAllows(tx, auth.tenantId, 'channels');
      }
      return row;
    });
    const id = existing?.id ?? uuidv7();
    const data = {
      name: input.name,
      ...this.credentials.seal(id, input.secret),
      tokenExpiresAt: input.tokenExpiresAt,
      webhookSecretHash: null,
      status: 'active' as const,
      lastError: null,
      connectedAt: new Date(),
    };
    let saved: Channel;
    try {
      saved = await this.prisma.withTenant(auth.tenantId, async (tx) => {
        const row = existing
          ? await tx.channel.update({ where: { id }, data })
          : await tx.channel.create({
              data: {
                id,
                tenantId: auth.tenantId,
                type: input.type,
                mode: 'cloud',
                externalId: input.externalId,
                ...data,
              },
            });
        await writeAudit(tx, {
          tenantId: auth.tenantId,
          userId: auth.userId,
          action: existing ? 'channel.reconnected' : 'channel.connected',
          entity: 'channel',
          entityId: row.id,
          data: { type: input.type, mode: 'cloud', name: input.name },
        });
        return row;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw apiError(
          HttpStatus.CONFLICT,
          'CONFLICT',
          'Этот аккаунт уже подключён к другой компании в Javob',
        );
      }
      throw error;
    }
    const item = toChannelItem(saved);
    await this.realtime.publish(auth.tenantId, WS_EVENTS.channelStatus, {
      id: item.id,
      status: item.status,
      lastError: null,
    });
    return item;
  }

  private async findChannel(auth: AuthContext, id: string, type: ChannelType): Promise<Channel> {
    if (!isUuid(id)) throw notFound('Channel not found');
    const channel = await this.prisma.withTenant(auth.tenantId, (tx) =>
      tx.channel.findFirst({ where: { id, tenantId: auth.tenantId, type } }),
    );
    if (!channel) throw notFound('Channel not found');
    return channel;
  }

  private async newState(state: OAuthState): Promise<string> {
    const token = randomBytes(24).toString('base64url');
    await this.redis.set(stateKey(token), JSON.stringify(state), 'EX', OAUTH_TTL_SEC);
    return token;
  }

  /** Single use: the state is deleted when read. */
  private async takeState(value: unknown, provider: Provider): Promise<OAuthState | null> {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(value)) return null;
    const raw = await this.redis.getdel(stateKey(value));
    if (!raw) return null;
    const state = JSON.parse(raw) as OAuthState;
    return state.provider === provider ? state : null;
  }

  private async readSelection(auth: AuthContext, selection: string): Promise<PageSelection> {
    const expired = () =>
      apiError(
        HttpStatus.GONE,
        'NOT_FOUND',
        'Выбор страницы устарел. Войдите через Facebook ещё раз.',
      );
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(selection)) throw expired();
    const raw = await this.redis.get(pagesKey(selection));
    if (!raw) throw expired();
    const data = this.crypto.decryptJson<Record<string, unknown>>(
      Buffer.from(raw, 'base64'),
      `fbpages:${selection}`,
    ) as unknown as PageSelection;
    // Only the company (and the user) that logged in may use the page tokens.
    if (data.tenantId !== auth.tenantId || data.userId !== auth.userId) throw expired();
    return data;
  }

  private callbackUrl(provider: 'instagram' | 'facebook'): string {
    return `${this.env.PUBLIC_API_URL.replace(/\/+$/, '')}/oauth/${provider}/callback`;
  }

  private webUrl(path: string, params: Record<string, string>): string {
    const url = new URL(`${this.env.PUBLIC_WEB_URL.replace(/\/+$/, '')}${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    return url.toString();
  }

  private metaError(error: unknown, message: string, invalidInput = false) {
    if (error instanceof MetaApiError && error.status > 0 && error.status < 500) {
      return apiError(
        invalidInput ? HttpStatus.UNPROCESSABLE_ENTITY : HttpStatus.BAD_GATEWAY,
        invalidInput ? 'CHANNEL_TOKEN_INVALID' : 'CHANNEL_API_ERROR',
        message,
        { meta: error.description, ...(error.code !== undefined ? { metaCode: error.code } : {}) },
      );
    }
    return apiError(HttpStatus.BAD_GATEWAY, 'CHANNEL_API_ERROR', message);
  }
}

function notConfigured(what: string) {
  return apiError(
    HttpStatus.SERVICE_UNAVAILABLE,
    'NOT_CONFIGURED',
    `Подключение ${what} ещё не настроено на сервере`,
  );
}

function expiresAt(): string {
  return new Date(Date.now() + OAUTH_TTL_SEC * 1000).toISOString();
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isConflict(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'getStatus' in error &&
    typeof (error as { getStatus: () => number }).getStatus === 'function' &&
    (error as { getStatus: () => number }).getStatus() === HttpStatus.CONFLICT
  );
}
