'use client';

import { type TemplateItem } from '@javob/shared';
import { type FormEvent, useState } from 'react';
import {
  createTemplate,
  deleteTemplate,
  type TemplateInput,
  updateTemplate,
} from '@/app/(app)/ai/actions';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Pill } from '@/components/ui/pill';
import { TextAreaField } from '@/components/ui/textarea-field';

const EMPTY: TemplateInput = {
  title: '',
  triggerKeywords: [],
  bodyRu: '',
  bodyTg: '',
  priority: 0,
  isActive: true,
};

function TemplateForm({
  initial,
  onSave,
  onCancel,
}: {
  initial: TemplateInput;
  onSave: (input: TemplateInput) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [t, setT] = useState(initial);
  const [keywords, setKeywords] = useState(initial.triggerKeywords.join(', '));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input: TemplateInput = {
      ...t,
      title: t.title.trim(),
      triggerKeywords: keywords
        .split(/[,\n]/)
        .map((k) => k.trim())
        .filter(Boolean),
      bodyRu: t.bodyRu?.trim() || null,
      bodyTg: t.bodyTg?.trim() || null,
    };
    if (!input.bodyRu && !input.bodyTg) return setError('Напишите текст хотя бы на одном языке');
    setBusy(true);
    setError(null);
    const failure = await onSave(input);
    setBusy(false);
    if (failure) setError(failure);
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-3 rounded-control border border-line bg-panel-2 p-4"
    >
      <Field
        label="Название"
        required
        maxLength={200}
        value={t.title}
        onChange={(e) => setT({ ...t, title: e.target.value })}
      />
      <Field
        label="Ключевые слова"
        value={keywords}
        onChange={(e) => setKeywords(e.target.value)}
        hint="Через запятую, на русском и таджикском: «цена дивана, нархи диван». Совпадают и другие формы слова."
      />
      <div className="grid gap-3 md:grid-cols-2">
        <TextAreaField
          label="Текст на русском"
          maxLength={4000}
          value={t.bodyRu ?? ''}
          onChange={(e) => setT({ ...t, bodyRu: e.target.value })}
        />
        <TextAreaField
          label="Текст на таджикском"
          maxLength={4000}
          value={t.bodyTg ?? ''}
          onChange={(e) => setT({ ...t, bodyTg: e.target.value })}
        />
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="w-40">
          <Field
            label="Приоритет"
            type="number"
            min={0}
            max={1000}
            value={t.priority}
            onChange={(e) => setT({ ...t, priority: Math.max(0, Number(e.target.value) || 0) })}
          />
        </div>
        <label className="flex min-h-10 items-center gap-2 text-[13px] font-medium">
          <input
            type="checkbox"
            checked={t.isActive}
            onChange={(e) => setT({ ...t, isActive: e.target.checked })}
            className="size-4 accent-[var(--ai)]"
          />
          Включён
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" disabled={busy || !t.title.trim()}>
          {busy ? 'Сохраняем…' : 'Сохранить'}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Отмена
        </Button>
        {error && (
          <span role="alert" className="text-[12.5px] text-bad">
            {error}
          </span>
        )}
      </div>
    </form>
  );
}

/** Quick replies: sent as written (no AI) when a keyword matches. Prices live here. */
export function TemplatesManager({
  initial,
  canEdit,
}: {
  initial: TemplateItem[];
  canEdit: boolean;
}) {
  const [items, setItems] = useState(initial);
  const [editing, setEditing] = useState<string | 'new' | null>(null);

  const failText = (code: string) =>
    code === 'FORBIDDEN'
      ? 'Нет прав'
      : code === 'PLAN_LIMIT'
        ? 'Достигнут лимит шаблонов'
        : 'Не удалось сохранить';

  async function save(id: string | 'new', input: TemplateInput): Promise<string | null> {
    const result = id === 'new' ? await createTemplate(input) : await updateTemplate(id, input);
    if (!result.ok) return failText(result.error.code);
    setItems((list) =>
      [...list.filter((t) => t.id !== result.data.id), result.data].sort(
        (a, b) => b.priority - a.priority || a.title.localeCompare(b.title, 'ru'),
      ),
    );
    setEditing(null);
    return null;
  }

  async function remove(t: TemplateItem) {
    if (!window.confirm(`Удалить шаблон «${t.title}»?`)) return;
    const result = await deleteTemplate(t.id);
    if (result.ok) setItems((list) => list.filter((x) => x.id !== t.id));
  }

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="font-display text-base font-semibold">Шаблоны ответов</h2>
          <p className="max-w-2xl text-[13px] text-muted">
            Если в сообщении клиента есть ключевое слово, уходит этот текст без участия AI. Цены,
            сроки и адреса пишите здесь: AI сам их не называет, если их нет в шаблонах или базе
            знаний.
          </p>
        </div>
        {canEdit && editing === null && (
          <Button variant="primary" onClick={() => setEditing('new')}>
            Новый шаблон
          </Button>
        )}
      </div>
      {editing === 'new' && (
        <TemplateForm
          initial={EMPTY}
          onSave={(input) => save('new', input)}
          onCancel={() => setEditing(null)}
        />
      )}
      {items.length === 0 && editing !== 'new' && (
        <p className="text-[13px] text-muted">Шаблонов пока нет.</p>
      )}
      <ul className="flex flex-col divide-y divide-line">
        {items.map((t) =>
          editing === t.id ? (
            <li key={t.id} className="py-3">
              <TemplateForm
                initial={{ ...t, bodyRu: t.bodyRu ?? '', bodyTg: t.bodyTg ?? '' }}
                onSave={(input) => save(t.id, input)}
                onCancel={() => setEditing(null)}
              />
            </li>
          ) : (
            <li key={t.id} className="flex flex-wrap items-start gap-3 py-3">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[14px] font-semibold">{t.title}</span>
                  {!t.isActive && <Pill>выключен</Pill>}
                  {t.priority > 0 && <Pill>приоритет {t.priority}</Pill>}
                </div>
                {t.triggerKeywords.length > 0 && (
                  <span className="flex flex-wrap gap-1">
                    {t.triggerKeywords.map((k) => (
                      <span
                        key={k}
                        className="rounded-[6px] bg-hover px-1.5 py-0.5 text-[11.5px] text-muted"
                      >
                        {k}
                      </span>
                    ))}
                  </span>
                )}
                {t.bodyRu && (
                  <p className="text-[13px]">
                    <span className="text-muted">RU: </span>
                    {t.bodyRu}
                  </p>
                )}
                {t.bodyTg && (
                  <p className="text-[13px]">
                    <span className="text-muted">TJ: </span>
                    {t.bodyTg}
                  </p>
                )}
              </div>
              {canEdit && editing === null && (
                <div className="flex gap-2">
                  <Button variant="default" onClick={() => setEditing(t.id)}>
                    Изменить
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => void remove(t)}
                    aria-label={`Удалить шаблон ${t.title}`}
                  >
                    Удалить
                  </Button>
                </div>
              )}
            </li>
          ),
        )}
      </ul>
    </Card>
  );
}
