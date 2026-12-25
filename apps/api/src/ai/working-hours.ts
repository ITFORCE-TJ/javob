import { type WorkingHours } from '@javob/shared';
import { z } from 'zod';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM');
export const workingHoursSchema = z.object({
  enabled: z.boolean(),
  days: z
    .partialRecord(z.enum(['1', '2', '3', '4', '5', '6', '7']), z.object({ from: time, to: time }))
    .default({}),
});

/** Reads ai_settings.working_hours; anything malformed means "no working hours set". */
export function parseWorkingHours(value: unknown): WorkingHours {
  const parsed = workingHoursSchema.safeParse(value);
  return parsed.success ? parsed.data : { enabled: false, days: {} };
}

const WEEKDAYS: Record<string, string> = {
  Mon: '1',
  Tue: '2',
  Wed: '3',
  Thu: '4',
  Fri: '5',
  Sat: '6',
  Sun: '7',
};

/**
 * Is `now` within the company's working hours in its time zone? With working hours switched off
 * the answer is always yes. A day missing from the list is a day off. "to" may be past midnight
 * only by writing it smaller than "from" (e.g. 20:00-02:00).
 */
export function isWithinWorkingHours(
  hours: WorkingHours,
  timeZone: string,
  now = new Date(),
): boolean {
  if (!hours.enabled) return true;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
  } catch {
    return true;
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const day = WEEKDAYS[get('weekday')];
  const minutes = Number(get('hour')) * 60 + Number(get('minute'));
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const range = day ? hours.days[day as keyof WorkingHours['days']] : undefined;
  if (!range) return false;
  const from = toMin(range.from);
  const to = toMin(range.to);
  return from <= to ? minutes >= from && minutes < to : minutes >= from || minutes < to;
}
