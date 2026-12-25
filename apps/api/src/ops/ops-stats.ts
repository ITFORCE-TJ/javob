import { QUEUES, type QueueName } from '@javob/shared';

export interface QueueCounts {
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
}

/** Numbers for /metrics and alerts. `window` = the last 15 minutes. */
export interface OpsStats {
  queues: Record<QueueName, QueueCounts>;
  window: { sent: number; failed: number; pendingOver5Min: number };
  webhookEventsPending: number;
  channels: { active: number; error: number };
}

export interface AlertThresholds {
  queueWaiting: number;
  sendFailureShare: number;
}

export interface Alert {
  /** Stable key, so the same problem is reported once per 30 minutes. */
  key: string;
  message: string;
}

/** Below this many sends in the window a failure share says nothing (one failure of two = 50%). */
export const MIN_SENDS_FOR_SHARE = 20;

/** Which alerts are on now (stages doc: queue > 100 jobs, send failures > 5%, Meta subscription lost). */
export function evaluateAlerts(stats: OpsStats, t: AlertThresholds): Alert[] {
  const alerts: Alert[] = [];
  for (const name of Object.values(QUEUES)) {
    const q = stats.queues[name];
    if (q && q.waiting > t.queueWaiting) {
      alerts.push({
        key: `queue:${name}`,
        message: `Очередь ${name}: ${q.waiting} задач ждут (порог ${t.queueWaiting}). Проверьте, работает ли worker.`,
      });
    }
  }
  const total = stats.window.sent + stats.window.failed;
  if (total >= MIN_SENDS_FOR_SHARE && stats.window.failed / total > t.sendFailureShare) {
    const share = Math.round((stats.window.failed / total) * 1000) / 10;
    alerts.push({
      key: 'send-failures',
      message: `За 15 минут не отправлено ${stats.window.failed} из ${total} сообщений (${share}%, порог ${t.sendFailureShare * 100}%).`,
    });
  }
  if (stats.window.pendingOver5Min > 0) {
    alerts.push({
      key: 'send-stuck',
      message: `${stats.window.pendingOver5Min} исходящих сообщений ждут отправки дольше 5 минут.`,
    });
  }
  if (stats.channels.error > 0) {
    alerts.push({
      key: 'channels-error',
      message: `Каналов с ошибкой: ${stats.channels.error} (токен истёк или подписка Meta отключена).`,
    });
  }
  return alerts;
}

const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

/** Prometheus text format (version 0.0.4). */
export function renderMetrics(stats: OpsStats): string {
  const lines: string[] = [];
  const gauge = (name: string, help: string, rows: Array<[Record<string, string>, number]>) => {
    lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} gauge`);
    for (const [labels, value] of rows) {
      const l = Object.entries(labels)
        .map(([k, v]) => `${k}="${esc(v)}"`)
        .join(',');
      lines.push(`${name}${l ? `{${l}}` : ''} ${value}`);
    }
  };
  const queueRows: Array<[Record<string, string>, number]> = [];
  for (const [queue, counts] of Object.entries(stats.queues)) {
    for (const [state, value] of Object.entries(counts)) queueRows.push([{ queue, state }, value]);
  }
  gauge('javob_queue_jobs', 'BullMQ jobs by queue and state', queueRows);
  gauge('javob_outbound_messages_15m', 'Outgoing messages in the last 15 minutes by result', [
    [{ result: 'sent' }, stats.window.sent],
    [{ result: 'failed' }, stats.window.failed],
    [{ result: 'pending_over_5m' }, stats.window.pendingOver5Min],
  ]);
  gauge('javob_webhook_events_pending', 'Stored webhook events not processed yet', [
    [{}, stats.webhookEventsPending],
  ]);
  gauge('javob_channels', 'Channels by status', [
    [{ status: 'active' }, stats.channels.active],
    [{ status: 'error' }, stats.channels.error],
  ]);
  return `${lines.join('\n')}\n`;
}
