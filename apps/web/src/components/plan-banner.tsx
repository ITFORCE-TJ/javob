import { type PlanUsage } from '@javob/shared';
import Link from 'next/link';
import { planWarningText } from '@/lib/team-format';

/** Thin amber line above the page when the plan's limits are close or the AI limit is used up. */
export function PlanBanner({ usage }: { usage: PlanUsage | null }) {
  const text = usage ? planWarningText(usage) : null;
  if (!text) return null;
  return (
    <Link
      href="/team"
      className="flex items-center gap-2 rounded-control border border-op/40 bg-op-soft px-3.5 py-2 text-[12.5px] font-medium text-op-ink hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-op/40"
    >
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-op" />
      <span className="min-w-0 flex-1">{text}</span>
      <span className="shrink-0 underline underline-offset-2">Подробнее</span>
    </Link>
  );
}
