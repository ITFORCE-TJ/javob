'use client';

import { type AssignmentMode, type TeamSettings } from '@javob/shared';
import { type FormEvent, useState } from 'react';
import { saveTeamSettings } from '@/app/(app)/team/actions';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { cn } from '@/lib/cn';

const MODES: { value: AssignmentMode; label: string; hint: string }[] = [
  {
    value: 'manual',
    label: 'Общая очередь',
    hint: 'Диалоги от AI ждут в очереди, операторы берут их сами',
  },
  {
    value: 'round_robin',
    label: 'По кругу между операторами онлайн',
    hint: 'Каждый новый диалог получает следующий оператор, который в сети и принимает диалоги',
  },
];

/** How handed-off conversations reach operators. Owners and admins edit, operators only read. */
export function AssignmentSettingsCard({
  initial,
  canEdit,
}: {
  initial: TeamSettings;
  canEdit: boolean;
}) {
  const [mode, setMode] = useState(initial.assignmentMode);
  const [max, setMax] = useState(String(initial.maxOpenPerOperator));
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const maxNumber = Number(max);
  const maxValid = Number.isInteger(maxNumber) && maxNumber >= 1 && maxNumber <= 200;
  const dirty = mode !== saved.assignmentMode || maxNumber !== saved.maxOpenPerOperator;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!maxValid) return setMessage({ ok: false, text: 'Укажите число от 1 до 200' });
    setBusy(true);
    setMessage(null);
    const result = await saveTeamSettings({ assignmentMode: mode, maxOpenPerOperator: maxNumber });
    setBusy(false);
    if (!result.ok) {
      return setMessage({
        ok: false,
        text: result.error.code === 'FORBIDDEN' ? 'Нет прав на изменение' : 'Не удалось сохранить',
      });
    }
    setSaved(result.data);
    setMode(result.data.assignmentMode);
    setMax(String(result.data.maxOpenPerOperator));
    setMessage({ ok: true, text: 'Сохранено' });
  }

  return (
    <Card className="p-5">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-display text-base font-semibold">Распределение диалогов</h2>
          {!canEdit && <p className="text-[12.5px] text-muted">Меняют владелец и администраторы</p>}
        </div>
        <fieldset className="flex flex-col gap-2" disabled={!canEdit}>
          <legend className="sr-only">Как диалоги попадают к операторам</legend>
          {MODES.map((option) => (
            <label
              key={option.value}
              className={cn(
                'flex cursor-pointer items-start gap-3 rounded-control border px-3 py-2.5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ai/25',
                mode === option.value ? 'border-op bg-op-soft' : 'border-line',
                !canEdit && 'cursor-default',
              )}
            >
              <input
                type="radio"
                name="assignment-mode"
                value={option.value}
                checked={mode === option.value}
                onChange={() => setMode(option.value)}
                className="mt-1 accent-[var(--op)]"
              />
              <span className="flex flex-col gap-0.5">
                <span className="text-[13.5px] font-medium">{option.label}</span>
                <span className="text-[12px] text-muted">{option.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="max-w-[260px]">
          <Field
            label="Открытых диалогов на оператора, не больше"
            type="number"
            inputMode="numeric"
            min={1}
            max={200}
            value={max}
            disabled={!canEdit}
            aria-invalid={!maxValid}
            onChange={(e) => setMax(e.target.value)}
            hint="Для автоматического распределения, от 1 до 200"
          />
        </div>
        {canEdit && (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="primary" disabled={busy || !dirty}>
              {busy ? 'Сохраняем…' : 'Сохранить'}
            </Button>
            {message && (
              <span
                role={message.ok ? 'status' : 'alert'}
                className={cn('text-[12.5px]', message.ok ? 'text-ai-ink' : 'text-bad')}
              >
                {message.text}
              </span>
            )}
          </div>
        )}
      </form>
    </Card>
  );
}
