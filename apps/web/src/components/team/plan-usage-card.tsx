import { type PlanUsage } from '@javob/shared';
import { Card } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';
import { cn } from '@/lib/cn';
import { AI_LIMIT_TEXT, formatNumber, formatUsd, usageLevel, usageShare } from '@/lib/team-format';

function UsageBar({ label, used, limit }: { label: string; used: number; limit: number }) {
  const level = usageLevel(used, limit);
  const percent = Math.round(usageShare(used, limit) * 100);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="font-medium">{label}</span>
        <span
          className={cn(
            'tabular-nums',
            level === 'ok' ? 'text-muted' : 'font-semibold text-op-ink',
          )}
        >
          {formatNumber(used)} из {formatNumber(limit)}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(used, limit)}
        aria-valuetext={`${formatNumber(used)} из ${formatNumber(limit)}`}
        className="h-2 overflow-hidden rounded-full bg-hover"
      >
        <div
          className={cn('h-full rounded-full', level === 'ok' ? 'bg-btn' : 'bg-op')}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

/** Plan limits and this month's usage; amber from 80% of a limit. */
export function PlanUsageCard({ usage }: { usage: PlanUsage }) {
  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-base font-semibold">Тариф и лимиты</h2>
        <Pill tone={usage.warnings.length || usage.aiLimitReached ? 'operator' : 'neutral'}>
          {usage.planName}
        </Pill>
      </div>
      {usage.aiLimitReached && (
        <p
          role="status"
          className="rounded-control bg-op-soft px-3 py-2 text-[12.5px] font-medium text-op-ink"
        >
          {AI_LIMIT_TEXT}
        </p>
      )}
      <UsageBar label="Сотрудники" used={usage.usage.users} limit={usage.limits.users} />
      <UsageBar label="Каналы" used={usage.usage.channels} limit={usage.limits.channels} />
      <UsageBar
        label="AI-ответы в этом месяце"
        used={usage.usage.aiReplies}
        limit={usage.limits.aiRepliesPerMonth}
      />
      <p className="text-[12px] text-muted">
        За месяц: {formatNumber(usage.usage.conversations)} диалогов, расход AI{' '}
        {formatUsd(usage.usage.aiCostUsd)}.
        {usage.warnings.length > 0 && !usage.aiLimitReached
          ? ' Лимит почти исчерпан: удалите лишнее или смените тариф.'
          : ''}
      </p>
    </Card>
  );
}
