import { type AnalyticsSummary } from '@javob/shared';
import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/cn';
import { formatDuration, formatNumber, formatShare, formatUsd } from '@/lib/team-format';

function Kpi({
  label,
  value,
  tone,
  children,
}: {
  label: string;
  value: string;
  tone?: 'ai' | 'operator';
  children?: ReactNode;
}) {
  return (
    <Card className="flex flex-col gap-1.5 p-4">
      <span className="text-[12.5px] font-medium text-muted">{label}</span>
      <span
        className={cn(
          'font-display text-[26px] font-semibold leading-tight tabular-nums',
          tone === 'ai' && 'text-ai-ink',
          tone === 'operator' && 'text-op-ink',
        )}
      >
        {value}
      </span>
      {children && <span className="text-[12px] leading-snug text-muted">{children}</span>}
    </Card>
  );
}

/** Headline numbers of the period. */
export function KpiCards({ summary }: { summary: AnalyticsSummary }) {
  const { totals, firstResponse } = summary;
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
      <Kpi label="Диалогов" value={formatNumber(totals.conversations)}>
        Сообщений от клиентов: {formatNumber(totals.messagesIn)}
      </Kpi>
      <Kpi label="Решено AI" value={formatShare(totals.aiResolvedShare)} tone="ai">
        {formatNumber(totals.aiResolved)} из {formatNumber(totals.aiResolvedBase)} завершённых
        диалогов
      </Kpi>
      <Kpi label="Первый ответ" value={formatDuration(firstResponse.medianSec)}>
        Медиана; 90% быстрее {formatDuration(firstResponse.p90Sec)}
        <br />
        AI: {formatDuration(firstResponse.aiMedianSec)} · операторы:{' '}
        {formatDuration(firstResponse.operatorMedianSec)}
      </Kpi>
      <Kpi label="Передачи оператору" value={formatNumber(totals.handoffs)} tone="operator">
        Когда AI не уверен или клиент просит человека
      </Kpi>
      <Kpi label="Расход AI" value={formatUsd(totals.aiCostUsd)}>
        AI-ответов: {formatNumber(totals.aiReplies)}
      </Kpi>
    </div>
  );
}
