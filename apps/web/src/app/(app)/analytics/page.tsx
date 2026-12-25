import { type AnalyticsSummary } from '@javob/shared';
import type { Metadata } from 'next';
import { BreakdownCards } from '@/components/analytics/breakdown-cards';
import { DailyChart } from '@/components/analytics/daily-chart';
import { KpiCards } from '@/components/analytics/kpi-cards';
import { OperatorsTable } from '@/components/analytics/operators-table';
import { PeriodSwitch } from '@/components/analytics/period-switch';
import { UnansweredList } from '@/components/analytics/unanswered-list';
import { PageHeader } from '@/components/page-header';
import { Card } from '@/components/ui/card';
import { parsePeriod } from '@/lib/analytics-format';
import { serverApi } from '@/lib/session';

export const metadata: Metadata = { title: 'Аналитика' };

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const period = parsePeriod((await searchParams).days);
  const summary = await serverApi<AnalyticsSummary>(`/analytics/summary?days=${period}`);
  const empty = summary.totals.conversations === 0 && summary.totals.messagesIn === 0;

  return (
    <>
      <PageHeader
        title="Аналитика"
        subtitle={`Как AI и операторы справляются с диалогами · часовой пояс ${summary.timezone}`}
        actions={<PeriodSwitch value={period} />}
      />
      {summary.ownOnly && (
        <p className="rounded-control border border-line bg-panel-2 px-3.5 py-2 text-[12.5px] text-muted">
          Вы видите цифры только по своим диалогам. Общую статистику компании видят владелец и
          администраторы.
        </p>
      )}
      <KpiCards summary={summary} />
      {empty ? (
        <Card className="flex flex-col items-center gap-2 p-10 text-center">
          <h2 className="font-display text-lg font-semibold">За этот период диалогов нет</h2>
          <p className="max-w-md text-[13.5px] text-muted">
            Статистика появится, когда клиенты напишут в подключённые каналы. Попробуйте выбрать
            период длиннее.
          </p>
        </Card>
      ) : (
        <>
          <DailyChart daily={summary.daily} />
          <BreakdownCards byChannel={summary.byChannel} handoffReasons={summary.handoffReasons} />
          <div className="grid gap-[22px] xl:grid-cols-2">
            <OperatorsTable operators={summary.operators} />
            <UnansweredList items={summary.unanswered} />
          </div>
        </>
      )}
    </>
  );
}
