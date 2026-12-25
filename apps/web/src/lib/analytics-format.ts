import { ANALYTICS_PERIODS, type AnalyticsPeriod, type HandoffReason } from '@javob/shared';

export const PERIOD_OPTIONS: { value: AnalyticsPeriod; label: string }[] = [
  { value: '1', label: 'Сегодня' },
  { value: '7', label: '7 дней' },
  { value: '30', label: '30 дней' },
  { value: '90', label: '90 дней' },
];

export function parsePeriod(value: string | string[] | undefined): AnalyticsPeriod {
  const raw = Array.isArray(value) ? value[0] : value;
  return (ANALYTICS_PERIODS as readonly string[]).includes(raw ?? '')
    ? (raw as AnalyticsPeriod)
    : '7';
}

/** Handoff reasons as list titles on the analytics screen. */
export const HANDOFF_REASON_TITLES: Record<HandoffReason, string> = {
  keyword: 'Ключевое слово',
  low_confidence: 'Низкая уверенность',
  no_knowledge: 'Нет ответа в базе',
  failures: 'Две ошибки подряд',
  request: 'Клиент попросил человека',
  error: 'Ошибка AI',
  budget: 'Дневной лимит расхода AI',
};

/** Rounds a chart maximum up to 1, 2 or 5 times a power of ten (at least 1). */
export function niceMax(value: number): number {
  if (!Number.isFinite(value) || value <= 1) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 5, 10]) {
    if (step * power >= value) return step * power;
  }
  return 10 * power;
}

/** Bar height in percent of the chart, 0..100. */
export function barPercent(value: number, max: number): number {
  if (!max || max <= 0 || value <= 0) return 0;
  return Math.min(100, Math.round((value / max) * 10_000) / 100);
}

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

/** "2026-12-05" -> "5 дек" (the date is already in the company's zone, so no conversion). */
export function dayLabel(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!match) return date;
  const month = MONTHS[Number(match[2]) - 1];
  return month ? `${Number(match[3])} ${month}` : date;
}

/** Indexes of the x-axis labels to show: at most `max`, always the first and the last. */
export function labelIndexes(count: number, max = 7): number[] {
  if (count <= 0) return [];
  if (count <= max) return Array.from({ length: count }, (_, i) => i);
  const step = (count - 1) / (max - 1);
  const result = new Set<number>();
  for (let i = 0; i < max; i++) result.add(Math.round(i * step));
  return [...result].sort((a, b) => a - b);
}
