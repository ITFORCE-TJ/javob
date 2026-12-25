import { type AnalyticsSummary } from '@javob/shared';
import { Card } from '@/components/ui/card';
import { HANDOFF_REASON_TITLES, barPercent } from '@/lib/analytics-format';
import { CHANNEL_COLORS, CHANNEL_NAMES } from '@/lib/inbox-format';
import { formatNumber } from '@/lib/team-format';

function Row({
  label,
  value,
  max,
  color,
  className,
}: {
  label: string;
  value: number;
  max: number;
  color?: string;
  className?: string;
}) {
  return (
    <li className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="inline-flex items-center gap-2">
          {color && (
            <span
              aria-hidden="true"
              className="size-2.5 rounded-[3px]"
              style={{ background: color }}
            />
          )}
          {label}
        </span>
        <span className="font-medium tabular-nums">{formatNumber(value)}</span>
      </div>
      <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-hover">
        <div
          className={className ?? 'h-full rounded-full'}
          style={{ width: `${barPercent(value, max)}%`, ...(color ? { background: color } : {}) }}
        />
      </div>
    </li>
  );
}

/** Conversations by channel and why the AI handed conversations off. */
export function BreakdownCards({
  byChannel,
  handoffReasons,
}: Pick<AnalyticsSummary, 'byChannel' | 'handoffReasons'>) {
  const channels = [...byChannel].sort((a, b) => b.conversations - a.conversations);
  const reasons = [...handoffReasons].sort((a, b) => b.count - a.count);
  const channelMax = Math.max(0, ...channels.map((c) => c.conversations));
  const reasonMax = Math.max(0, ...reasons.map((r) => r.count));
  return (
    <div className="grid gap-[22px] lg:grid-cols-2">
      <Card className="flex flex-col gap-3 p-5">
        <h2 className="font-display text-base font-semibold">По каналам</h2>
        {channels.length === 0 ? (
          <p className="text-[13px] text-muted">Нет диалогов за период</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {channels.map((c) => (
              <Row
                key={c.type}
                label={CHANNEL_NAMES[c.type]}
                value={c.conversations}
                max={channelMax}
                color={CHANNEL_COLORS[c.type]}
              />
            ))}
          </ul>
        )}
      </Card>
      <Card className="flex flex-col gap-3 p-5">
        <h2 className="font-display text-base font-semibold">Почему AI передал диалог</h2>
        {reasons.length === 0 ? (
          <p className="text-[13px] text-muted">AI не передавал диалоги за этот период</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {reasons.map((r) => (
              <Row
                key={r.reason}
                label={HANDOFF_REASON_TITLES[r.reason]}
                value={r.count}
                max={reasonMax}
                className="h-full rounded-full bg-op"
              />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
