import { HttpStatus } from '@nestjs/common';
import { planOf, PLAN_WARN_SHARE, type PlanUsage } from '@javob/shared';
import { apiError } from '../common/errors';
import { type TenantTx } from '../prisma/prisma.service';

export type LimitedResource = 'users' | 'channels';

async function counts(tx: TenantTx, tenantId: string) {
  const [users, channels] = await Promise.all([
    tx.user.count({ where: { tenantId } }),
    tx.channel.count({ where: { tenantId, status: { not: 'disconnected' } } }),
  ]);
  return { users, channels };
}

/**
 * Throws 409 PLAN_LIMIT when adding one more user / channel would go over the company's plan.
 * Reconnecting an existing channel is not "adding": pass `existing` = true to skip the check.
 */
export async function assertPlanAllows(
  tx: TenantTx,
  tenantId: string,
  resource: LimitedResource,
): Promise<void> {
  const tenant = await tx.tenant.findFirstOrThrow({
    where: { id: tenantId },
    select: { plan: true },
  });
  const plan = planOf(tenant.plan);
  const used = (await counts(tx, tenantId))[resource];
  const limit = plan.limits[resource];
  if (used >= limit) {
    throw apiError(
      HttpStatus.CONFLICT,
      'PLAN_LIMIT',
      resource === 'users'
        ? `Тариф «${plan.name}» позволяет до ${limit} сотрудников`
        : `Тариф «${plan.name}» позволяет до ${limit} каналов`,
      { resource, limit, plan: plan.id },
    );
  }
}

/** Counters of the current month against the plan (GET /company/usage, the warning banner). */
export async function planUsage(
  tx: TenantTx,
  tenantId: string,
  now = new Date(),
): Promise<PlanUsage> {
  const tenant = await tx.tenant.findFirstOrThrow({
    where: { id: tenantId },
    select: { plan: true },
  });
  const plan = planOf(tenant.plan);
  const period = now.toISOString().slice(0, 7);
  const { users, channels } = await counts(tx, tenantId);
  const counter = await tx.usageCounter.findUnique({
    where: { tenantId_period: { tenantId, period } },
  });
  const usage = {
    users,
    channels,
    aiReplies: counter?.aiReplies ?? 0,
    conversations: counter?.conversations ?? 0,
    aiCostUsd: Number(counter?.aiCostUsd ?? 0),
  };
  const warnings = (['users', 'channels', 'aiReplies'] as const).filter((key) => {
    const limit = key === 'aiReplies' ? plan.limits.aiRepliesPerMonth : plan.limits[key];
    return usage[key] >= limit * PLAN_WARN_SHARE;
  });
  return {
    plan: plan.id,
    planName: plan.name,
    limits: plan.limits,
    period,
    usage,
    aiLimitReached: usage.aiReplies >= plan.limits.aiRepliesPerMonth,
    warnings,
  };
}
