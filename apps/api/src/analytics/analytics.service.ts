import { Injectable } from '@nestjs/common';
import {
  type AnalyticsSummary,
  type ChannelType,
  type HandoffReason,
  type UserRole,
} from '@javob/shared';
import { type AuthContext } from '../auth/auth-context';
import { Prisma } from '../generated/prisma/client';
import { PrismaService, type TenantTx } from '../prisma/prisma.service';
import { operatorMedianReplySec } from './reply-times';

const DAY_MS = 86_400_000;
/** A conversation is judged "resolved by AI" only after the customer was quiet this long. */
const QUIET_MS = DAY_MS;

interface ConvAggregate {
  conversations: bigint;
  ai_resolved: bigint;
  ai_resolved_base: bigint;
  median_sec: number | null;
  p90_sec: number | null;
  ai_median_sec: number | null;
  operator_median_sec: number | null;
}

const num = (v: bigint | number | null | undefined) => Number(v ?? 0);
const round = (v: number | null) => (v === null ? null : Math.round(v));

/**
 * GET /analytics/summary: numbers for one period in the company's time zone. Owners and admins see
 * the whole company; operators see only conversations they were assigned to or answered.
 */
@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  summary(auth: AuthContext, days: number, now = new Date()): Promise<AnalyticsSummary> {
    const ownOnly = auth.role === 'operator';
    return this.prisma.withTenant(
      auth.tenantId,
      async (tx) => {
        const tenant = await tx.tenant.findFirstOrThrow({
          where: { id: auth.tenantId },
          select: { timezone: true },
        });
        const tz = tenant.timezone;
        const [start] = await tx.$queryRaw<{ from: Date }[]>`
          SELECT ((date_trunc('day', ${now}::timestamptz AT TIME ZONE ${tz})
                   - make_interval(days => ${days - 1}::int)) AT TIME ZONE ${tz}) AS "from"`;
        const range = { from: start!.from, to: now };
        const own = ownOnly
          ? Prisma.sql`AND (c.assignee_id = ${auth.userId}::uuid OR EXISTS (
              SELECT 1 FROM messages om WHERE om.conversation_id = c.id AND om.tenant_id = c.tenant_id
                AND om.sender_user_id = ${auth.userId}::uuid))`
          : Prisma.empty;
        const t = auth.tenantId;

        const conv = await this.conversationStats(tx, t, range, own, now);
        const daily = await this.daily(tx, t, range, own, tz, now);
        const byChannel = await tx.$queryRaw<{ type: ChannelType; conversations: bigint }[]>`
          SELECT ch.type, count(*) AS conversations
          FROM conversations c JOIN channels ch ON ch.id = c.channel_id
          WHERE c.tenant_id = ${t}::uuid AND c.created_at >= ${range.from} AND c.created_at < ${range.to} ${own}
          GROUP BY ch.type ORDER BY count(*) DESC`;
        const [messages] = await tx.$queryRaw<{ messages_in: bigint }[]>`
          SELECT count(*) AS messages_in
          FROM messages m JOIN conversations c ON c.id = m.conversation_id
          WHERE m.tenant_id = ${t}::uuid AND m.direction = 'in'
            AND m.created_at >= ${range.from} AND m.created_at < ${range.to} ${own}`;
        const reasons = await tx.$queryRaw<{ reason: HandoffReason; count: bigint }[]>`
          SELECT h.reason, count(*) AS count
          FROM handoffs h JOIN conversations c ON c.id = h.conversation_id
          WHERE h.tenant_id = ${t}::uuid AND h.created_at >= ${range.from} AND h.created_at < ${range.to} ${own}
          GROUP BY h.reason ORDER BY count(*) DESC`;
        const [ai] = await tx.$queryRaw<{ replies: bigint; cost: Prisma.Decimal | null }[]>`
          SELECT count(*) FILTER (WHERE r.decision IN ('reply', 'draft')) AS replies,
                 sum(r.cost_usd) AS cost
          FROM ai_runs r JOIN conversations c ON c.id = r.conversation_id
          WHERE r.tenant_id = ${t}::uuid AND r.created_at >= ${range.from} AND r.created_at < ${range.to} ${own}`;
        const operators = await this.operators(tx, t, range, ownOnly ? auth.userId : null);
        const unanswered = await tx.$queryRaw<
          {
            conversation_id: string;
            text: string | null;
            reason: HandoffReason;
            created_at: Date;
          }[]
        >`
          SELECT h.conversation_id, q.text, h.reason, h.created_at
          FROM handoffs h
          JOIN conversations c ON c.id = h.conversation_id
          LEFT JOIN LATERAL (
            SELECT m.text FROM messages m
            WHERE m.conversation_id = h.conversation_id AND m.tenant_id = h.tenant_id
              AND m.direction = 'in' AND m.created_at <= h.created_at AND m.text IS NOT NULL
            ORDER BY m.created_at DESC LIMIT 1
          ) q ON true
          WHERE h.tenant_id = ${t}::uuid AND h.reason IN ('no_knowledge', 'low_confidence')
            AND h.created_at >= ${range.from} AND h.created_at < ${range.to} ${own}
          ORDER BY h.created_at DESC LIMIT 10`;

        const handoffs = reasons.reduce((sum, r) => sum + num(r.count), 0);
        const base = num(conv.ai_resolved_base);
        return {
          from: range.from.toISOString(),
          to: range.to.toISOString(),
          days,
          timezone: tz,
          totals: {
            conversations: num(conv.conversations),
            messagesIn: num(messages?.messages_in),
            aiResolved: num(conv.ai_resolved),
            aiResolvedBase: base,
            aiResolvedShare: base > 0 ? num(conv.ai_resolved) / base : null,
            handoffs,
            aiReplies: num(ai?.replies),
            aiCostUsd: Number(ai?.cost ?? 0),
          },
          firstResponse: {
            medianSec: round(conv.median_sec),
            p90Sec: round(conv.p90_sec),
            aiMedianSec: round(conv.ai_median_sec),
            operatorMedianSec: round(conv.operator_median_sec),
          },
          daily,
          byChannel: byChannel.map((r) => ({ type: r.type, conversations: num(r.conversations) })),
          handoffReasons: reasons.map((r) => ({ reason: r.reason, count: num(r.count) })),
          operators,
          unanswered: unanswered
            .filter((u) => u.text)
            .map((u) => ({
              conversationId: u.conversation_id,
              text: u.text!.slice(0, 300),
              reason: u.reason,
              createdAt: u.created_at.toISOString(),
            })),
          ownOnly,
        };
      },
      { timeoutMs: 30_000 },
    );
  }

  /** Per conversation started in the period: first customer message, first answer, who answered, AI-only. */
  private async conversationStats(
    tx: TenantTx,
    t: string,
    range: { from: Date; to: Date },
    own: Prisma.Sql,
    now: Date,
  ): Promise<ConvAggregate> {
    const quietBefore = new Date(now.getTime() - QUIET_MS);
    const [row] = await tx.$queryRaw<ConvAggregate[]>`
      WITH conv AS (${this.convCte(t, range, own)}),
      judged AS (
        SELECT conv.*,
          (conv.status = 'closed' OR conv.last_customer_msg_at < ${quietBefore}) AS is_judged,
          extract(epoch FROM conv.first_out - conv.first_in) AS response_sec
        FROM conv
      )
      SELECT count(*) AS conversations,
        count(*) FILTER (WHERE is_judged AND NOT handed_off AND NOT has_operator AND has_ai) AS ai_resolved,
        count(*) FILTER (WHERE is_judged) AS ai_resolved_base,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY response_sec)::float8 AS median_sec,
        percentile_cont(0.9) WITHIN GROUP (ORDER BY response_sec)::float8 AS p90_sec,
        (percentile_cont(0.5) WITHIN GROUP (ORDER BY response_sec)
          FILTER (WHERE responder = 'ai'))::float8 AS ai_median_sec,
        (percentile_cont(0.5) WITHIN GROUP (ORDER BY response_sec)
          FILTER (WHERE responder = 'operator'))::float8 AS operator_median_sec
      FROM judged`;
    return row!;
  }

  private convCte(t: string, range: { from: Date; to: Date }, own: Prisma.Sql): Prisma.Sql {
    return Prisma.sql`
      SELECT c.id, c.created_at, c.status, c.last_customer_msg_at, fi.first_in, fo.first_out, fo.responder,
        EXISTS (SELECT 1 FROM handoffs h WHERE h.conversation_id = c.id AND h.tenant_id = c.tenant_id) AS handed_off,
        EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.tenant_id = c.tenant_id
          AND m.direction = 'out' AND m.sender_type = 'operator' AND NOT m.is_draft) AS has_operator,
        EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.tenant_id = c.tenant_id
          AND m.direction = 'out' AND m.sender_type = 'ai' AND NOT m.is_draft
          AND m.delivery_status <> 'failed') AS has_ai
      FROM conversations c
      LEFT JOIN LATERAL (
        SELECT min(m.created_at) AS first_in FROM messages m
        WHERE m.conversation_id = c.id AND m.tenant_id = c.tenant_id AND m.direction = 'in'
      ) fi ON true
      LEFT JOIN LATERAL (
        SELECT m.created_at AS first_out, m.sender_type::text AS responder FROM messages m
        WHERE m.conversation_id = c.id AND m.tenant_id = c.tenant_id AND m.direction = 'out'
          AND NOT m.is_draft AND m.sender_type IN ('ai', 'operator') AND m.created_at >= fi.first_in
        ORDER BY m.created_at LIMIT 1
      ) fo ON true
      WHERE c.tenant_id = ${t}::uuid AND c.created_at >= ${range.from} AND c.created_at < ${range.to} ${own}`;
  }

  private async daily(
    tx: TenantTx,
    t: string,
    range: { from: Date; to: Date },
    own: Prisma.Sql,
    tz: string,
    now: Date,
  ): Promise<AnalyticsSummary['daily']> {
    const quietBefore = new Date(now.getTime() - QUIET_MS);
    const rows = await tx.$queryRaw<
      { day: string; conversations: bigint; ai_resolved: bigint; handoffs: bigint }[]
    >`
      WITH days AS (
        SELECT to_char(d, 'YYYY-MM-DD') AS day
        FROM generate_series(
          (${range.from}::timestamptz AT TIME ZONE ${tz})::date,
          (${range.to}::timestamptz AT TIME ZONE ${tz})::date,
          interval '1 day'
        ) d
      ),
      conv AS (${this.convCte(t, range, own)}),
      per_day AS (
        SELECT to_char(conv.created_at AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS day,
          count(*) AS conversations,
          count(*) FILTER (
            WHERE (conv.status = 'closed' OR conv.last_customer_msg_at < ${quietBefore})
              AND NOT handed_off AND NOT has_operator AND has_ai
          ) AS ai_resolved
        FROM conv GROUP BY 1
      ),
      handoffs_per_day AS (
        SELECT to_char(h.created_at AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS day, count(*) AS handoffs
        FROM handoffs h JOIN conversations c ON c.id = h.conversation_id
        WHERE h.tenant_id = ${t}::uuid AND h.created_at >= ${range.from} AND h.created_at < ${range.to} ${own}
        GROUP BY 1
      )
      SELECT days.day, coalesce(p.conversations, 0) AS conversations,
        coalesce(p.ai_resolved, 0) AS ai_resolved, coalesce(hd.handoffs, 0) AS handoffs
      FROM days
      LEFT JOIN per_day p ON p.day = days.day
      LEFT JOIN handoffs_per_day hd ON hd.day = days.day
      ORDER BY days.day`;
    return rows.map((r) => ({
      date: r.day,
      conversations: num(r.conversations),
      aiResolved: num(r.ai_resolved),
      handoffs: num(r.handoffs),
    }));
  }

  private async operators(
    tx: TenantTx,
    t: string,
    range: { from: Date; to: Date },
    onlyUserId: string | null,
  ): Promise<AnalyticsSummary['operators']> {
    const users = await tx.user.findMany({
      where: { tenantId: t, ...(onlyUserId ? { id: onlyUserId } : {}) },
      select: { id: true, name: true, role: true },
      orderBy: { createdAt: 'asc' },
    });
    const stats = await tx.$queryRaw<{ user_id: string; replies: bigint; conversations: bigint }[]>`
      SELECT m.sender_user_id AS user_id, count(*) AS replies,
             count(DISTINCT m.conversation_id) AS conversations
      FROM messages m
      WHERE m.tenant_id = ${t}::uuid AND m.direction = 'out' AND m.sender_type = 'operator'
        AND NOT m.is_draft AND m.sender_user_id IS NOT NULL
        AND m.created_at >= ${range.from} AND m.created_at < ${range.to}
      GROUP BY m.sender_user_id`;
    const byUser = new Map(stats.map((s) => [s.user_id, s]));
    const medians = await operatorMedianReplySec(tx, t, range.from, range.to);
    return users
      .map((u) => ({
        userId: u.id,
        name: u.name,
        role: u.role as UserRole,
        replies: num(byUser.get(u.id)?.replies),
        conversations: num(byUser.get(u.id)?.conversations),
        medianFirstReplySec: medians.get(u.id) ?? null,
      }))
      .sort((a, b) => b.replies - a.replies);
  }
}
