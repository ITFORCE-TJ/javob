'use client';

import { type AiSettingsItem, type ConversationMode, type WorkingHours } from '@javob/shared';
import { type FormEvent, useState } from 'react';
import { saveAiSettings } from '@/app/(app)/ai/actions';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { TextAreaField } from '@/components/ui/textarea-field';
import { cn } from '@/lib/cn';

const MODES: { value: ConversationMode; label: string; note: string }[] = [
  { value: 'ai_draft', label: 'Черновик', note: 'AI пишет, оператор проверяет и отправляет' },
  { value: 'ai', label: 'AI отвечает сам', note: 'Ответ уходит клиенту сразу' },
  { value: 'human', label: 'Только оператор', note: 'AI не участвует' },
];

const DAYS: { key: keyof WorkingHours['days']; label: string }[] = [
  { key: '1', label: 'Пн' },
  { key: '2', label: 'Вт' },
  { key: '3', label: 'Ср' },
  { key: '4', label: 'Чт' },
  { key: '5', label: 'Пт' },
  { key: '6', label: 'Сб' },
  { key: '7', label: 'Вс' },
];

const MODELS = [
  { value: '', label: 'По умолчанию на сервере' },
  { value: 'claude-opus-5-6', label: 'Claude Opus 5.6 — точнее, дороже' },
  { value: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6 — баланс' },
  { value: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 — быстрее и дешевле' },
];

const splitKeywords = (value: string) =>
  value
    .split(/[,\n]/)
    .map((k) => k.trim())
    .filter(Boolean);

export function AiSettingsForm({
  initial,
  canEdit,
}: {
  initial: AiSettingsItem;
  canEdit: boolean;
}) {
  const [s, setS] = useState(initial);
  const [keywords, setKeywords] = useState(initial.handoffKeywords.join(', '));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const set = <K extends keyof AiSettingsItem>(key: K, value: AiSettingsItem[K]) =>
    setS((prev) => ({ ...prev, [key]: value }));

  function setDay(key: keyof WorkingHours['days'], value: { from: string; to: string } | null) {
    const days = { ...s.workingHours.days };
    if (value) days[key] = value;
    else delete days[key];
    set('workingHours', { ...s.workingHours, days });
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage(null);
    const result = await saveAiSettings({
      personaPrompt: s.personaPrompt,
      model: s.model || null,
      confidenceThreshold: s.confidenceThreshold,
      handoffKeywords: splitKeywords(keywords),
      workingHours: s.workingHours,
      replyDelaySec: s.replyDelaySec,
      defaultMode: s.defaultMode,
      handoffMessageRu: s.handoffMessageRu,
      handoffMessageTg: s.handoffMessageTg,
      offHoursMessageRu: s.offHoursMessageRu,
      offHoursMessageTg: s.offHoursMessageTg,
    });
    setSaving(false);
    if (!result.ok) {
      setMessage({
        ok: false,
        text:
          result.error.code === 'FORBIDDEN'
            ? 'Менять настройки могут владелец и администраторы'
            : 'Не удалось сохранить. Проверьте поля.',
      });
      return;
    }
    setS(result.data);
    setKeywords(result.data.handoffKeywords.join(', '));
    setMessage({ ok: true, text: 'Сохранено' });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      {!s.aiAvailable && (
        <p
          role="status"
          className="rounded-card border border-line bg-op-soft px-4 py-3 text-[13px] text-op-ink"
        >
          AI не подключён на сервере: новые диалоги идут операторам. Чтобы включить, администратор
          сервера указывает ключи Claude и Voyage (AI_PROVIDER и EMBEDDINGS_PROVIDER).
        </p>
      )}
      <fieldset disabled={!canEdit} className="grid gap-4 xl:grid-cols-2">
        <Card className="flex flex-col gap-4 p-5">
          <h2 className="font-display text-base font-semibold">Как отвечает AI</h2>
          <div role="radiogroup" aria-label="Режим новых диалогов" className="flex flex-col gap-2">
            <span className="text-[13px] font-medium">Режим новых диалогов</span>
            {MODES.map((m) => (
              <label
                key={m.value}
                className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-control border px-3 py-2.5',
                  s.defaultMode === m.value ? 'border-ai bg-ai-soft' : 'border-line',
                )}
              >
                <input
                  type="radio"
                  name="defaultMode"
                  value={m.value}
                  checked={s.defaultMode === m.value}
                  onChange={() => set('defaultMode', m.value)}
                  className="mt-1 accent-[var(--ai)]"
                />
                <span className="flex flex-col">
                  <span className="text-[13.5px] font-medium">{m.label}</span>
                  <span className="text-[12px] text-muted">{m.note}</span>
                </span>
              </label>
            ))}
          </div>
          <TextAreaField
            label="О компании и тоне ответов"
            hint="Что продаёте, как обращаться к клиентам. AI отвечает только по базе знаний и шаблонам."
            value={s.personaPrompt}
            maxLength={4000}
            onChange={(e) => set('personaPrompt', e.target.value)}
          />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ai-model" className="text-[13px] font-medium">
              Модель
            </label>
            <select
              id="ai-model"
              value={s.model ?? ''}
              onChange={(e) => set('model', e.target.value || null)}
              className="h-10 rounded-control border border-line bg-panel px-3 text-[13.5px] text-text outline-none focus-visible:border-ai focus-visible:ring-2 focus-visible:ring-ai/25"
            >
              {MODELS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.value === '' ? `${m.label} (${s.defaultModel})` : m.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ai-threshold" className="flex justify-between text-[13px] font-medium">
              <span>Порог уверенности</span>
              <span className="font-display tabular-nums">{s.confidenceThreshold.toFixed(2)}</span>
            </label>
            <input
              id="ai-threshold"
              type="range"
              min={0.5}
              max={0.95}
              step={0.05}
              value={s.confidenceThreshold}
              onChange={(e) => set('confidenceThreshold', Number(e.target.value))}
              className="accent-[var(--ai)]"
            />
            <p className="text-xs text-muted">
              Ниже порога AI не отвечает, а передаёт диалог оператору.
            </p>
          </div>
          <Field
            label="Пауза перед ответом, секунд"
            type="number"
            min={0}
            max={60}
            value={s.replyDelaySec}
            onChange={(e) =>
              set('replyDelaySec', Math.max(0, Math.min(60, Number(e.target.value) || 0)))
            }
            hint="Если клиент пишет несколькими сообщениями подряд, AI ответит на все сразу."
          />
        </Card>

        <Card className="flex flex-col gap-4 p-5">
          <h2 className="font-display text-base font-semibold">Передача оператору</h2>
          <TextAreaField
            label="Слова, после которых диалог сразу уходит оператору"
            hint="Через запятую. Уже включены: оператор, живой человек, менеджер, жалоба, одам, шикоят."
            value={keywords}
            rows={2}
            onChange={(e) => setKeywords(e.target.value)}
          />
          <TextAreaField
            label="Сообщение клиенту при передаче (русский)"
            rows={2}
            value={s.handoffMessageRu}
            onChange={(e) => set('handoffMessageRu', e.target.value)}
          />
          <TextAreaField
            label="Сообщение клиенту при передаче (таджикский)"
            rows={2}
            value={s.handoffMessageTg}
            onChange={(e) => set('handoffMessageTg', e.target.value)}
          />
          <div className="flex flex-col gap-2">
            <label className="flex items-center gap-2 text-[13px] font-medium">
              <input
                type="checkbox"
                checked={s.workingHours.enabled}
                onChange={(e) =>
                  set('workingHours', { ...s.workingHours, enabled: e.target.checked })
                }
                className="size-4 accent-[var(--ai)]"
              />
              Рабочие часы операторов
            </label>
            {s.workingHours.enabled && (
              <div className="flex flex-col gap-1.5">
                {DAYS.map((d) => {
                  const range = s.workingHours.days[d.key];
                  return (
                    <div key={d.key} className="flex flex-wrap items-center gap-2 text-[13px]">
                      <label className="flex w-16 items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={Boolean(range)}
                          onChange={(e) =>
                            setDay(d.key, e.target.checked ? { from: '09:00', to: '18:00' } : null)
                          }
                          className="accent-[var(--ai)]"
                        />
                        {d.label}
                      </label>
                      {range ? (
                        <>
                          <input
                            type="time"
                            aria-label={`${d.label}: с`}
                            value={range.from}
                            onChange={(e) => setDay(d.key, { ...range, from: e.target.value })}
                            className="h-9 rounded-control border border-line bg-panel px-2"
                          />
                          <span className="text-muted">—</span>
                          <input
                            type="time"
                            aria-label={`${d.label}: до`}
                            value={range.to}
                            onChange={(e) => setDay(d.key, { ...range, to: e.target.value })}
                            className="h-9 rounded-control border border-line bg-panel px-2"
                          />
                        </>
                      ) : (
                        <span className="text-muted">выходной</span>
                      )}
                    </div>
                  );
                })}
                <TextAreaField
                  label="Сообщение в нерабочее время (русский)"
                  rows={2}
                  value={s.offHoursMessageRu}
                  onChange={(e) => set('offHoursMessageRu', e.target.value)}
                />
                <TextAreaField
                  label="Сообщение в нерабочее время (таджикский)"
                  rows={2}
                  value={s.offHoursMessageTg}
                  onChange={(e) => set('offHoursMessageTg', e.target.value)}
                />
              </div>
            )}
          </div>
        </Card>
      </fieldset>
      {canEdit && (
        <div className="flex items-center gap-3">
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? 'Сохраняем…' : 'Сохранить настройки'}
          </Button>
          {message && (
            <span
              role="status"
              className={cn('text-[13px]', message.ok ? 'text-ai-ink' : 'text-bad')}
            >
              {message.text}
            </span>
          )}
        </div>
      )}
    </form>
  );
}
