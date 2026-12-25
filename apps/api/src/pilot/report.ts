import { type AnalyticsSummary, type HandoffReason } from '@javob/shared';
import { AnalyticsService } from '../analytics/analytics.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Daily pilot review (stages doc, week 6: "every day go through the conversations where the AI was
 * wrong or handed off; fix templates, knowledge base and prompt"). For one company and a period it
 * collects the MVP numbers (share resolved by AI, first reply time, lost messages) and the list of
 * conversations to read, then renders it as Markdown for the owner.
 *
 * Message texts are customer data: the report is printed to the terminal of the server, never sent
 * anywhere. `includeText: false` leaves texts out.
 */

export interface ReviewMessage {
  at: Date;
  who: 'contact' | 'ai' | 'operator' | 'system';
  text: string;
  draft: boolean;
}

export interface ReviewItem {
  conversationId: string;
  channel: string;
  kind: 'handoff' | 'ai_failed' | 'low_confidence';
  reason: string;
  at: Date;
  confidence: number | null;
  messages: ReviewMessage[];
}

export interface PilotReport {
  tenant: { id: string; name: string; plan: string; timezone: string };
  from: Date;
  to: Date;
  summary: AnalyticsSummary;
  ai: { replies: number; drafts: number; handoffs: number; failed: number; costUsd: number };
  reliability: {
    webhooksUnprocessed: number;
    webhooksWithError: number;
    outboundFailed: number;
    outboundStuck: number;
  };
  review: ReviewItem[];
  criteria: Array<{ name: string; target: string; value: string; ok: boolean | null }>;
}

export interface PilotReportOptions {
  /** Period length in days ending now, in the company's time zone (same as the Analytics screen). */
  days: number;
  /** AI runs below this confidence are listed for review even if they were sent. */
  lowConfidence: number;
  /** Messages shown before each review point. */
  contextMessages: number;
  includeText: boolean;
  maxItems: number;
  now?: Date;
}

export const DEFAULT_REPORT_OPTIONS: PilotReportOptions = {
  days: 1,
  lowConfidence: 0.75,
  contextMessages: 6,
  includeText: true,
  maxItems: 50,
};

const STUCK_MS = 5 * 60_000;

export async function buildPilotReport(
  prisma: PrismaService,
  tenantId: string,
  options: Partial<PilotReportOptions> = {},
): Promise<PilotReport> {
  const o = { ...DEFAULT_REPORT_OPTIONS, ...options };
  const now = o.now ?? new Date();
  const owner = await prisma.withTenant(tenantId, (tx) =>
    tx.user.findFirst({ where: { tenantId, role: 'owner' }, orderBy: { createdAt: 'asc' } }),
  );
  if (!owner) throw new Error(`Company ${tenantId} not found or has no owner`);
  const summary = await new AnalyticsService(prisma).summary(
    { tenantId, userId: owner.id, role: 'owner' },
    o.days,
    now,
  );
  const from = new Date(summary.from);
  const to = now;

  return prisma.withTenant(
    tenantId,
    async (tx) => {
      const tenant = await tx.tenant.findFirstOrThrow({
        where: { id: tenantId },
        select: { id: true, name: true, plan: true, timezone: true },
      });
      const period = { gte: from, lt: to };

      const runs = await tx.aiRun.groupBy({
        by: ['decision'],
        where: { tenantId, createdAt: period },
        _count: { _all: true },
        _sum: { costUsd: true },
      });
      const count = (d: string) => runs.find((r) => r.decision === d)?._count._all ?? 0;
      const ai = {
        replies: count('reply'),
        drafts: count('draft'),
        handoffs: count('handoff'),
        failed: count('failed'),
        costUsd: runs.reduce((s, r) => s + Number(r._sum.costUsd ?? 0), 0),
      };

      const stuckBefore = new Date(now.getTime() - STUCK_MS);
      // One query at a time: parallel queries on one transaction's connection are deprecated in pg.
      const webhooksUnprocessed = await tx.webhookEvent.count({
        where: { tenantId, processedAt: null, receivedAt: { gte: from, lt: stuckBefore } },
      });
      const webhooksWithError = await tx.webhookEvent.count({
        where: { tenantId, receivedAt: period, processedAt: null, error: { not: null } },
      });
      const outboundFailed = await tx.message.count({
        where: { tenantId, direction: 'out', deliveryStatus: 'failed', createdAt: period },
      });
      const outboundStuck = await tx.message.count({
        where: {
          tenantId,
          direction: 'out',
          isDraft: false,
          deliveryStatus: 'pending',
          createdAt: { gte: from, lt: stuckBefore },
        },
      });

      const handoffs = await tx.handoff.findMany({
        where: { tenantId, createdAt: period },
        orderBy: { createdAt: 'asc' },
        take: o.maxItems,
        select: { conversationId: true, reason: true, details: true, createdAt: true },
      });
      const weakRuns = await tx.aiRun.findMany({
        where: {
          tenantId,
          createdAt: period,
          OR: [
            { decision: 'failed' },
            { decision: { in: ['reply', 'draft'] }, confidence: { lt: o.lowConfidence } },
          ],
        },
        orderBy: { createdAt: 'asc' },
        take: o.maxItems,
        select: {
          conversationId: true,
          decision: true,
          confidence: true,
          reason: true,
          createdAt: true,
        },
      });

      const points: Array<Omit<ReviewItem, 'channel' | 'messages'>> = [
        ...handoffs.map((h) => ({
          conversationId: h.conversationId,
          kind: 'handoff' as const,
          reason: handoffLabel(h.reason) + (h.details ? `: ${h.details}` : ''),
          at: h.createdAt,
          confidence: null,
        })),
        ...weakRuns.map((r) => ({
          conversationId: r.conversationId,
          kind: r.decision === 'failed' ? ('ai_failed' as const) : ('low_confidence' as const),
          reason:
            r.reason ?? (r.decision === 'failed' ? 'нет ответа модели' : 'низкая уверенность'),
          at: r.createdAt,
          confidence: r.confidence,
        })),
      ]
        .sort((a, b) => a.at.getTime() - b.at.getTime())
        .slice(0, o.maxItems);

      const convIds = [...new Set(points.map((p) => p.conversationId))];
      const convs = await tx.conversation.findMany({
        where: { tenantId, id: { in: convIds } },
        select: { id: true, channel: { select: { type: true } } },
      });
      const channelOf = new Map(convs.map((c) => [c.id, c.channel.type as string]));

      const review: ReviewItem[] = [];
      for (const p of points) {
        const msgs = await tx.message.findMany({
          where: { tenantId, conversationId: p.conversationId, createdAt: { lte: p.at } },
          orderBy: { createdAt: 'desc' },
          take: o.contextMessages,
          select: {
            createdAt: true,
            senderType: true,
            text: true,
            isDraft: true,
            attachments: true,
          },
        });
        review.push({
          ...p,
          channel: channelOf.get(p.conversationId) ?? '?',
          messages: msgs.reverse().map((m) => ({
            at: m.createdAt,
            who: m.senderType,
            text: o.includeText ? messageText(m.text, m.attachments) : '[текст скрыт]',
            draft: m.isDraft,
          })),
        });
      }

      const reliability = { webhooksUnprocessed, webhooksWithError, outboundFailed, outboundStuck };
      return {
        tenant,
        from,
        to,
        summary,
        ai,
        reliability,
        review,
        criteria: mvpCriteria(summary, reliability),
      };
    },
    { timeoutMs: 60_000 },
  );
}

function messageText(text: string | null, attachments: unknown): string {
  const files = Array.isArray(attachments) ? attachments.length : 0;
  const base = (text ?? '').replace(/\s+/g, ' ').trim();
  const clipped = base.length > 400 ? `${base.slice(0, 400)}…` : base;
  const extra = files > 0 ? ` [вложений: ${files}]` : '';
  return clipped + extra || '[пусто]';
}

const HANDOFF_LABELS: Record<HandoffReason, string> = {
  keyword: 'ключевое слово',
  low_confidence: 'низкая уверенность',
  no_knowledge: 'нет ответа в базе знаний',
  failures: 'две ошибки подряд',
  request: 'клиент попросил человека',
  error: 'ошибка',
  budget: 'дневной лимит AI',
};

export function handoffLabel(reason: HandoffReason): string {
  return HANDOFF_LABELS[reason] ?? reason;
}

/** The MVP criteria from the stages doc, checked on this period. null = not enough data yet. */
export function mvpCriteria(
  s: AnalyticsSummary,
  r: PilotReport['reliability'],
): PilotReport['criteria'] {
  const share = s.totals.aiResolvedShare;
  const first = s.firstResponse.aiMedianSec ?? s.firstResponse.medianSec;
  // Errored webhooks are a part of the unprocessed ones (an error is cleared when a retry succeeds).
  const lost = r.webhooksUnprocessed + r.outboundFailed + r.outboundStuck;
  return [
    {
      name: 'AI сам закрывает типовые вопросы',
      target: '≥ 50%',
      value:
        share === null
          ? 'нет данных'
          : `${Math.round(share * 100)}% (${s.totals.aiResolved} из ${s.totals.aiResolvedBase})`,
      ok: share === null ? null : share >= 0.5,
    },
    {
      name: 'Первый ответ AI',
      target: '< 30 с (медиана)',
      value: first === null ? 'нет данных' : `${first} с`,
      ok: first === null ? null : first < 30,
    },
    {
      name: 'Потерянные сообщения',
      target: '0',
      value: String(lost),
      ok: lost === 0,
    },
  ];
}

const WHO: Record<ReviewMessage['who'], string> = {
  contact: 'Клиент',
  ai: 'AI',
  operator: 'Оператор',
  system: 'Система',
};

const KIND: Record<ReviewItem['kind'], string> = {
  handoff: 'Передан оператору',
  ai_failed: 'AI не смог ответить',
  low_confidence: 'AI ответил неуверенно',
};

function fmt(d: Date, tz: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: tz,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

const mark = (ok: boolean | null) => (ok === null ? '—' : ok ? 'да' : 'нет');

/** Markdown for the owner. Russian, like the app. */
export function renderPilotReport(r: PilotReport): string {
  const tz = r.tenant.timezone;
  const t = r.summary.totals;
  const lines: string[] = [];
  lines.push(`# Пилот: ${r.tenant.name}`);
  lines.push('');
  lines.push(`Период: ${fmt(r.from, tz)} – ${fmt(r.to, tz)} (${tz}), тариф ${r.tenant.plan}.`);
  lines.push('');
  lines.push('## Критерии MVP');
  lines.push('');
  lines.push('| Критерий | Цель | Сейчас | Выполнен |');
  lines.push('| --- | --- | --- | --- |');
  for (const c of r.criteria)
    lines.push(`| ${c.name} | ${c.target} | ${c.value} | ${mark(c.ok)} |`);
  lines.push('');
  lines.push('## Цифры за период');
  lines.push('');
  lines.push(`- Новых диалогов: ${t.conversations}, входящих сообщений: ${t.messagesIn}`);
  lines.push(
    `- AI: ответов ${r.ai.replies}, черновиков ${r.ai.drafts}, передач оператору ${r.ai.handoffs}, без ответа ${r.ai.failed}`,
  );
  lines.push(`- Расход на AI: $${r.ai.costUsd.toFixed(2)}`);
  const fr = r.summary.firstResponse;
  lines.push(
    `- Первый ответ: медиана ${fr.medianSec ?? '—'} с, p90 ${fr.p90Sec ?? '—'} с; AI ${fr.aiMedianSec ?? '—'} с, оператор ${fr.operatorMedianSec ?? '—'} с`,
  );
  if (r.summary.handoffReasons.length > 0) {
    const reasons = r.summary.handoffReasons
      .map((h) => `${handoffLabel(h.reason)} ${h.count}`)
      .join(', ');
    lines.push(`- Причины передачи: ${reasons}`);
  }
  const rel = r.reliability;
  lines.push(
    `- Надёжность: вебхуков не обработано дольше 5 минут ${rel.webhooksUnprocessed} (из них с ошибкой ${rel.webhooksWithError}); исходящих с ошибкой ${rel.outboundFailed}, зависших дольше 5 минут ${rel.outboundStuck}`,
  );
  lines.push('');
  lines.push(`## Разобрать (${r.review.length})`);
  lines.push('');
  if (r.review.length === 0) {
    lines.push('Передач оператору и неуверенных ответов за период нет.');
  }
  r.review.forEach((item, i) => {
    const conf = item.confidence === null ? '' : `, уверенность ${item.confidence.toFixed(2)}`;
    lines.push(`### ${i + 1}. ${KIND[item.kind]} · ${item.channel} · ${fmt(item.at, tz)}${conf}`);
    lines.push('');
    lines.push(`Причина: ${item.reason}. Диалог \`${item.conversationId}\`.`);
    lines.push('');
    for (const m of item.messages) {
      const draft = m.draft ? ' (черновик)' : '';
      lines.push(`> **${WHO[m.who]}${draft}**, ${fmt(m.at, tz)}: ${m.text}`);
      lines.push('>');
    }
    if (lines[lines.length - 1] === '>') lines.pop();
    lines.push('');
    lines.push('Что поправить: шаблон / база знаний / промпт / ключевые слова передачи / ничего.');
    lines.push('');
  });
  return `${lines.join('\n')}\n`;
}
