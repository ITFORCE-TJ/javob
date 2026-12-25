import { type AnalyticsSummary } from '@javob/shared';
import Link from 'next/link';
import { LocalTime } from '@/components/local-time';
import { Card } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';
import { HANDOFF_REASON_TITLES } from '@/lib/analytics-format';

/** Questions the AI could not answer: candidates for the knowledge base. */
export function UnansweredList({ items }: { items: AnalyticsSummary['unanswered'] }) {
  return (
    <Card className="flex flex-col">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pb-3 pt-4">
        <h2 className="font-display text-base font-semibold">Вопросы без ответа</h2>
        <Link
          href="/knowledge"
          className="text-[12.5px] font-medium text-ai-ink underline-offset-2 hover:underline"
        >
          Дополнить базу знаний
        </Link>
      </div>
      {items.length === 0 ? (
        <p className="px-5 pb-5 text-[13px] text-muted">AI ответил на все вопросы за этот период</p>
      ) : (
        <ul className="flex flex-col border-t border-line">
          {items.map((item) => (
            <li
              key={`${item.conversationId}-${item.createdAt}`}
              className="border-b border-line-2 last:border-b-0"
            >
              <Link
                href={`/inbox?c=${encodeURIComponent(item.conversationId)}`}
                className="flex flex-col gap-1.5 px-5 py-3 hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ai/25"
              >
                <span className="line-clamp-2 text-[13.5px]">{item.text}</span>
                <span className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
                  <Pill tone="operator">{HANDOFF_REASON_TITLES[item.reason]}</Pill>
                  <LocalTime iso={item.createdAt} format="datetime" />
                  <span className="sr-only">Открыть диалог</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
