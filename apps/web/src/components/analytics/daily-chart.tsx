import { type AnalyticsSummary } from '@javob/shared';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/cn';
import { barPercent, dayLabel, labelIndexes, niceMax } from '@/lib/analytics-format';

type Day = AnalyticsSummary['daily'][number];

const SERIES = [
  { key: 'conversations', label: 'Диалоги', className: 'bg-muted/45' },
  { key: 'aiResolved', label: 'Решено AI', className: 'bg-ai' },
  { key: 'handoffs', label: 'Передано оператору', className: 'bg-op' },
] as const satisfies ReadonlyArray<{ key: keyof Day; label: string; className: string }>;

/** Bars per day: conversations (neutral), solved by AI (emerald), handed off (amber). */
export function DailyChart({ daily }: { daily: Day[] }) {
  const max = niceMax(
    Math.max(0, ...daily.flatMap((d) => [d.conversations, d.aiResolved, d.handoffs])),
  );
  const shown = new Set(labelIndexes(daily.length, 7));
  const dense = daily.length > 31;

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-base font-semibold">По дням</h2>
        <ul
          aria-label="Обозначения"
          className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted"
        >
          {SERIES.map((s) => (
            <li key={s.key} className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className={cn('size-2.5 rounded-[3px]', s.className)} />
              {s.label}
            </li>
          ))}
        </ul>
      </div>

      <div aria-hidden="true" className="flex gap-2">
        <div className="flex h-[200px] flex-col justify-between pb-0 text-right text-[11px] tabular-nums text-muted">
          <span>{max}</span>
          <span>{Number.isInteger(max / 2) ? max / 2 : ''}</span>
          <span>0</span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="relative h-[200px] border-b border-line">
            <div className="absolute inset-x-0 top-0 border-t border-dashed border-line-2" />
            <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-line-2" />
            <div className={cn('relative flex h-full items-end', dense ? 'gap-px' : 'gap-1')}>
              {daily.map((day) => (
                <div
                  key={day.date}
                  title={`${dayLabel(day.date)}: диалогов ${day.conversations}, решено AI ${day.aiResolved}, передано ${day.handoffs}`}
                  className="flex h-full min-w-0 flex-1 items-end justify-center gap-px"
                >
                  {SERIES.map((s) => (
                    <div
                      key={s.key}
                      className={cn('min-w-0 flex-1 rounded-t-[2px]', s.className)}
                      style={{ height: `${barPercent(day[s.key], max)}%`, maxWidth: 14 }}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
          <div className="flex">
            {daily.map((day, i) => (
              <span
                key={day.date}
                className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center text-[11px] text-muted"
              >
                {shown.has(i) ? dayLabel(day.date) : ''}
              </span>
            ))}
          </div>
        </div>
      </div>

      <table className="sr-only">
        <caption>Диалоги по дням</caption>
        <thead>
          <tr>
            <th scope="col">День</th>
            {SERIES.map((s) => (
              <th key={s.key} scope="col">
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {daily.map((day) => (
            <tr key={day.date}>
              <th scope="row">{dayLabel(day.date)}</th>
              {SERIES.map((s) => (
                <td key={s.key}>{day[s.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
