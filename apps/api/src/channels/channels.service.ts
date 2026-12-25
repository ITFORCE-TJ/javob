import { randomBytes } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { type ChannelItem, type TelegramBusinessLink, WS_EVENTS } from '@javob/shared';
import { type Redis } from 'ioredis';
import { type AuthContext } from '../auth/auth-context';
import { writeAudit } from '../audit/audit';
import { assertPlanAllows } from '../team/plan-limits';
import { apiError, isUniqueViolation, notFound } from '../common/errors';
import { isUuid, uuidv7 } from '../common/uuid7';
import { ENV } from '../config/config.module';
import { type Env } from '../config/env';
import { type Channel } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimePublisher } from '../realtime/realtime.publisher';
import { REDIS } from '../redis/redis.module';
import { hashSecret } from './adapters/telegram/telegram.adapter';
import { TelegramApi, TelegramApiError } from './adapters/telegram/telegram-api';
import { ChannelCredentials } from './channel-credentials';
import { MetaChannelsService } from './meta-channels.service';
import { toChannelItem } from './channel.mapper';

export { toChannelItem };
import { TELEGRAM_LINK_TTL_SEC, telegramLinkKey } from '../ingest/telegram-business-keys';

/** Updates the company's own bot receives (business_* only matter for the shared bot). */
export const TELEGRAM_ALLOWED_UPDATES = ['message', 'edited_message', 'callback_query'];
export const TELEGRAM_SHARED_ALLOWED_UPDATES = [
  'message',
  'business_connection',
  'business_message',
  'edited_business_message',
  'deleted_business_messages',
];

/** 32 characters of A-Z a-z 0-9 _ - (allowed in Telegram's secret_token). */
export function randomWebhookSecret(): string {
  return randomBytes(24).toString('base64url');
}

/** Connected channels of the company. Credentials are written here and never returned. */
@Injectable()
export class ChannelsService {
  private readonly logger = new Logger(ChannelsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly telegram: TelegramApi,
    private readonly credentials: ChannelCredentials,
    private readonly realtime: RealtimePublisher,
    private readonly meta: MetaChannelsService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV)
    private readonly env: Pick<
      Env,
      'PUBLIC_API_URL' | 'TELEGRAM_SHARED_BOT_TOKEN' | 'TELEGRAM_SHARED_BOT_USERNAME'
    >,
  ) {}

  async list(auth: AuthContext): Promise<ChannelItem[]> {
    const rows = await this.prisma.withTenant(auth.tenantId, (tx) =>
      tx.channel.findMany({
        where: { tenantId: auth.tenantId },
        orderBy: { createdAt: 'asc' },
      }),
    );
    return rows.map(toChannelItem);
  }

  /**
   * Own bot by token: getMe checks the token, setWebhook points the bot at
   * /webhooks/telegram/:channelId with a fresh secret_token. Connecting the same bot again
   * (e.g. after a token change in @BotFather) updates the existing channel.
   */
  async connectTelegramBot(auth: AuthContext, token: string): Promise<ChannelItem> {
    let bot;
    try {
      bot = await this.telegram.getMe(token);
    } catch (error) {
      throw this.telegramError(error, 'Telegram не принял токен. Проверьте его в @BotFather.');
    }
    const externalId = String(bot.id);
    const name = bot.username ? `@${bot.username}` : bot.first_name;

    // Checked before Telegram's webhook is touched: a channel over the plan is never half-connected.
    const existing = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const row = await tx.channel.findFirst({
        where: { tenantId: auth.tenantId, type: 'telegram', externalId },
        select: { id: true, status: true },
      });
      if (!row || row.status === 'disconnected') {
        await assertPlanAllows(tx, auth.tenantId, 'channels');
      }
      return row;
    });
    const channelId = existing?.id ?? uuidv7();
    const secret = randomWebhookSecret();
    const webhookUrl = `${this.env.PUBLIC_API_URL.replace(/\/+$/, '')}/webhooks/telegram/${channelId}`;

    try {
      await this.telegram.call(token, 'setWebhook', {
        url: webhookUrl,
        secret_token: secret,
        allowed_updates: TELEGRAM_ALLOWED_UPDATES,
        max_connections: 40,
      });
    } catch (error) {
      throw this.telegramError(
        error,
        'Telegram не смог установить вебхук. Адрес API должен быть доступен по HTTPS.',
      );
    }

    const sealed = this.credentials.seal(channelId, { botToken: token });
    const data = {
      name,
      ...sealed,
      webhookSecretHash: hashSecret(secret),
      status: 'active' as const,
      lastError: null,
      connectedAt: new Date(),
    };
    let channel: Channel;
    try {
      channel = await this.prisma.withTenant(auth.tenantId, async (tx) => {
        const saved = existing
          ? await tx.channel.update({ where: { id: channelId }, data })
          : await tx.channel.create({
              data: {
                id: channelId,
                tenantId: auth.tenantId,
                type: 'telegram',
                mode: 'bot',
                externalId,
                ...data,
              },
            });
        await writeAudit(tx, {
          tenantId: auth.tenantId,
          userId: auth.userId,
          action: existing ? 'channel.reconnected' : 'channel.connected',
          entity: 'channel',
          entityId: saved.id,
          data: { type: 'telegram', mode: 'bot', name },
        });
        return saved;
      });
    } catch (error) {
      if (!existing) {
        // The webhook now points at a channel that does not exist: undo it if we can.
        await this.telegram.call(token, 'deleteWebhook').catch(() => undefined);
      }
      if (isUniqueViolation(error)) {
        throw apiError(
          HttpStatus.CONFLICT,
          'CONFLICT',
          'Этот бот уже подключён к другой компании в Javob',
        );
      }
      throw error;
    }
    const item = toChannelItem(channel);
    await this.realtime.publish(auth.tenantId, WS_EVENTS.channelStatus, {
      id: item.id,
      status: item.status,
      lastError: null,
    });
    return item;
  }

  /** Telegram Business: a single-use t.me link that ties the owner's Telegram account to us. */
  async createBusinessLink(auth: AuthContext): Promise<TelegramBusinessLink> {
    const username = this.env.TELEGRAM_SHARED_BOT_USERNAME;
    if (!this.env.TELEGRAM_SHARED_BOT_TOKEN || !username) {
      throw apiError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'NOT_CONFIGURED',
        'Подключение через Telegram Business ещё не настроено на сервере',
      );
    }
    const tenant = await this.prisma.withTenant(auth.tenantId, (tx) =>
      tx.tenant.findFirst({ where: { id: auth.tenantId }, select: { name: true } }),
    );
    const token = randomBytes(24).toString('base64url');
    await this.redis.set(
      telegramLinkKey(token),
      JSON.stringify({ tenantId: auth.tenantId, companyName: tenant?.name ?? '' }),
      'EX',
      TELEGRAM_LINK_TTL_SEC,
    );
    return {
      url: `https://t.me/${username}?start=${token}`,
      botUsername: username,
      expiresAt: new Date(Date.now() + TELEGRAM_LINK_TTL_SEC * 1000).toISOString(),
    };
  }

  /**
   * Stops receiving and sending on the channel; conversations stay. Own bot: deleteWebhook and the
   * token is wiped. Business: the owner removes the bot in Telegram settings too (we cannot).
   */
  async disconnect(auth: AuthContext, id: string): Promise<ChannelItem> {
    if (!isUuid(id)) throw notFound('Channel not found');
    const channel = await this.prisma.withTenant(auth.tenantId, (tx) =>
      tx.channel.findFirst({ where: { id, tenantId: auth.tenantId } }),
    );
    if (!channel) throw notFound('Channel not found');

    if (channel.type === 'telegram' && channel.mode === 'bot' && channel.credentials) {
      try {
        const creds = this.credentials.open(channel.id, channel.credentials);
        if (typeof creds?.botToken === 'string') {
          await this.telegram.call(creds.botToken, 'deleteWebhook');
        }
      } catch (error) {
        this.logger.warn(`deleteWebhook failed for channel ${channel.id}: ${String(error)}`);
      }
    }
    await this.meta.releaseOnMeta(channel);
    const updated = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const saved = await tx.channel.update({
        where: { id: channel.id },
        data: {
          status: 'disconnected',
          lastError: null,
          credentials: null,
          webhookSecretHash: null,
          tokenExpiresAt: null,
        },
      });
      await writeAudit(tx, {
        tenantId: auth.tenantId,
        userId: auth.userId,
        action: 'channel.disconnected',
        entity: 'channel',
        entityId: channel.id,
        data: { type: channel.type, mode: channel.mode },
      });
      return saved;
    });
    await this.realtime.publish(auth.tenantId, WS_EVENTS.channelStatus, {
      id: updated.id,
      status: updated.status,
      lastError: null,
    });
    return toChannelItem(updated);
  }

  private telegramError(error: unknown, message: string) {
    if (error instanceof TelegramApiError && (error.status === 401 || error.status === 404)) {
      return apiError(HttpStatus.UNPROCESSABLE_ENTITY, 'CHANNEL_TOKEN_INVALID', message);
    }
    const description = error instanceof TelegramApiError ? error.description : undefined;
    return apiError(HttpStatus.BAD_GATEWAY, 'CHANNEL_API_ERROR', message, {
      ...(description ? { telegram: description } : {}),
    });
  }
}
