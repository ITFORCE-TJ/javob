import { type TenantTx } from '../prisma/prisma.service';

/**
 * Median seconds from a customer message to the operator's first reply after it, per user, for
 * operator replies sent since `since`. Only the first company message after each customer message
 * counts (later ones in the same turn are not "replies"). One query; used by the team list and analytics.
 */
export async function operatorMedianReplySec(
  tx: TenantTx,
  tenantId: string,
  since: Date,
  until: Date = new Date(),
): Promise<Map<string, number>> {
  const rows = await tx.$queryRaw<{ user_id: string; median: number | null }[]>`
    SELECT r.sender_user_id AS user_id,
           percentile_cont(0.5) WITHIN GROUP (
             ORDER BY extract(epoch FROM r.created_at - q.created_at)
           )::float8 AS median
    FROM messages r
    JOIN LATERAL (
      SELECT m.created_at FROM messages m
      WHERE m.conversation_id = r.conversation_id AND m.tenant_id = r.tenant_id
        AND m.direction = 'in' AND m.created_at <= r.created_at
      ORDER BY m.created_at DESC
      LIMIT 1
    ) q ON true
    WHERE r.tenant_id = ${tenantId}::uuid
      AND r.direction = 'out' AND r.sender_type = 'operator' AND NOT r.is_draft
      AND r.sender_user_id IS NOT NULL
      AND r.created_at >= ${since} AND r.created_at < ${until}
      AND NOT EXISTS (
        SELECT 1 FROM messages p
        WHERE p.conversation_id = r.conversation_id AND p.tenant_id = r.tenant_id
          AND p.direction = 'out' AND NOT p.is_draft
          AND p.created_at > q.created_at AND p.created_at < r.created_at
      )
    GROUP BY r.sender_user_id`;
  return new Map(
    rows.filter((r) => r.median !== null).map((r) => [r.user_id, Math.round(r.median!)]),
  );
}
