import { type AnalyticsSummary } from '@javob/shared';
import { Card } from '@/components/ui/card';
import { formatDuration, formatNumber, ROLE_LABELS } from '@/lib/team-format';

/** Replies and speed per staff member in the period. */
export function OperatorsTable({ operators }: Pick<AnalyticsSummary, 'operators'>) {
  const rows = [...operators].sort((a, b) => b.replies - a.replies);
  return (
    <Card className="flex flex-col">
      <h2 className="px-5 pb-3 pt-4 font-display text-base font-semibold">Операторы</h2>
      {rows.length === 0 ? (
        <p className="px-5 pb-5 text-[13px] text-muted">Операторы не отвечали за этот период</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-[13px]">
            <thead className="border-y border-line bg-panel-2 text-[11.5px] uppercase tracking-[0.05em] text-muted">
              <tr>
                <th scope="col" className="px-5 py-2 font-semibold">
                  Сотрудник
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Ответов
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Диалогов
                </th>
                <th scope="col" className="px-5 py-2 text-right font-semibold">
                  Первый ответ
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.userId} className="border-b border-line-2 last:border-b-0">
                  <th scope="row" className="px-5 py-2.5 font-medium">
                    {o.name}
                    <span className="block text-[11.5px] font-normal text-muted">
                      {ROLE_LABELS[o.role]}
                    </span>
                  </th>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatNumber(o.replies)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    {formatNumber(o.conversations)}
                  </td>
                  <td className="px-5 py-2.5 text-right tabular-nums">
                    {formatDuration(o.medianFirstReplySec)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
