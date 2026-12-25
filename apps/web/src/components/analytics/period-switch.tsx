import { type AnalyticsPeriod } from '@javob/shared';
import Link from 'next/link';
import { cn } from '@/lib/cn';
import { PERIOD_OPTIONS } from '@/lib/analytics-format';

/** Period links (?days=), so the choice survives reloads and can be shared. */
export function PeriodSwitch({ value }: { value: AnalyticsPeriod }) {
  return (
    <nav aria-label="Период" className="flex gap-1 rounded-control bg-hover p-1">
      {PERIOD_OPTIONS.map((option) => (
        <Link
          key={option.value}
          href={`/analytics?days=${option.value}`}
          aria-current={option.value === value ? 'page' : undefined}
          className={cn(
            'inline-flex min-h-[32px] items-center rounded-[8px] px-2.5 text-[12.5px] font-medium text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ai/25',
            option.value === value && 'bg-panel text-text shadow-card',
          )}
        >
          {option.label}
        </Link>
      ))}
    </nav>
  );
}
