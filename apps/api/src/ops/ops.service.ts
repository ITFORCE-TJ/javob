import { timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { QUEUES, type QueueName } from '@javob/shared';
import { type Redis } from 'ioredis';
import { ENV } from '../config/config.module';
import { type Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queues/queues.module';
import { REDIS } from '../redis/redis.module';
import { type Alert, evaluateAlerts, type OpsStats, type QueueCounts } from './ops-stats';
import { captureAlert } from './sentry';

const WINDOW_MS = 15 * 60_000;
/** The same alert is repeated at most this often while the problem lasts. */
const ALERT_REPEAT_SEC = 30 * 60;

type OpsEnv = Pick<
  Env,
  | 'METRICS_TOKEN'
  | 'ALERT_TELEGRAM_BOT_TOKEN'
  | 'ALERT_TELEGRAM_CHAT_ID'
  | 'ALERT_QUEUE_WAITING'
  | 'ALERT_SEND_FAILURE_SHARE'
  | 'TELEGRAM_API_URL'
>;

/** Queue depths and send results across companies (counts only), metrics and alerts. */
@Injectable()
export class OpsService {
  private readonly logger = new Logger(OpsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: QueueService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: OpsEnv,
  ) {}

  /** Constant-time check of the /metrics bearer token. */
  metricsTokenMatches(header: string | undefined): boolean {
    const expected = this.env.METRICS_TOKEN;
    if (!expected || !header?.startsWith('Bearer ')) return false;
    const a = Buffer.from(header.slice(7));
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  get metricsEnabled(): boolean {
    return Boolean(this.env.METRICS_TOKEN);
  }

  async stats(now = new Date()): Promise<OpsStats> {
    const byName: Record<QueueName, QueueCounts> = {} as Record<QueueName, QueueCounts>;
    const queues: Record<QueueName, { getJobCounts: QueueService['ingest']['getJobCounts'] }> = {
      [QUEUES.ingest]: this.queues.ingest,
      [QUEUES.aiReply]: this.queues.aiReply,
      [QUEUES.outbound]: this.queues.outbound,
      [QUEUES.kbIndex]: this.queues.kbIndex,
      [QUEUES.maintenance]: this.queues.maintenance,
    };
    for (const [name, queue] of Object.entries(queues) as Array<
      [QueueName, (typeof queues)[QueueName]]
    >) {
      const c = await queue.getJobCounts('waiting', 'active', 'delayed', 'failed', 'prioritized');
      byName[name] = {
        waiting: (c.waiting ?? 0) + (c.prioritized ?? 0),
        active: c.active ?? 0,
        delayed: c.delayed ?? 0,
        failed: c.failed ?? 0,
      };
    }
    const [row] = await this.prisma.$queryRaw<
      {
        outbound_sent: bigint;
        outbound_failed: bigint;
        outbound_pending_old: bigint;
        webhook_pending: bigint;
        channels_active: bigint;
        channels_error: bigint;
      }[]
    >`SELECT * FROM ops_stats(${new Date(now.getTime() - WINDOW_MS)}::timestamptz)`;
    return {
      queues: byName,
      window: {
        sent: Number(row?.outbound_sent ?? 0),
        failed: Number(row?.outbound_failed ?? 0),
        pendingOver5Min: Number(row?.outbound_pending_old ?? 0),
      },
      webhookEventsPending: Number(row?.webhook_pending ?? 0),
      channels: {
        active: Number(row?.channels_active ?? 0),
        error: Number(row?.channels_error ?? 0),
      },
    };
  }

  /** Every minute from maintenance: logs, Sentry and (optional) a Telegram chat; each alert once per 30 min. */
  async checkAlerts(): Promise<Alert[]> {
    const alerts = evaluateAlerts(await this.stats(), {
      queueWaiting: this.env.ALERT_QUEUE_WAITING,
      sendFailureShare: this.env.ALERT_SEND_FAILURE_SHARE,
    });
    const sent: Alert[] = [];
    for (const alert of alerts) {
      const fresh = await this.redis.set(`alert:${alert.key}`, '1', 'EX', ALERT_REPEAT_SEC, 'NX');
      if (fresh !== 'OK') continue;
      this.logger.error(`ALERT ${alert.key}: ${alert.message}`);
      captureAlert(alert.message, alert.key);
      await this.sendTelegram(`Javob: ${alert.message}`);
      sent.push(alert);
    }
    return sent;
  }

  private async sendTelegram(text: string): Promise<void> {
    const { ALERT_TELEGRAM_BOT_TOKEN: token, ALERT_TELEGRAM_CHAT_ID: chatId } = this.env;
    if (!token || !chatId) return;
    try {
      const res = await fetch(`${this.env.TELEGRAM_API_URL}/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) this.logger.warn(`Telegram alert failed: HTTP ${res.status}`);
    } catch (error) {
      this.logger.warn(
        `Telegram alert failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
