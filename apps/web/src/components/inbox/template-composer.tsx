'use client';

import { type WaTemplateItem } from '@javob/shared';
import { useEffect, useState } from 'react';
import { fetchWaTemplates } from '@/app/(app)/channels/actions';
import { Button } from '@/components/ui/button';
import { previewTemplate } from '@/lib/inbox-format';

/**
 * WhatsApp after the 24-hour window: only a template that Meta approved can be sent. The operator
 * picks one, fills its {{n}} parameters and sees the text the customer will get.
 */
export function TemplateComposer({
  channelId,
  canSync,
  onSend,
}: {
  channelId: string;
  canSync: boolean;
  onSend: (templateId: string, params: string[]) => Promise<string | null>;
}) {
  const [templates, setTemplates] = useState<WaTemplateItem[] | null>(null);
  const [selectedId, setSelectedId] = useState<string>('');
  const [params, setParams] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    setError(null);
    const result = await fetchWaTemplates(channelId, true);
    if (!result.ok) {
      setTemplates([]);
      return setError('Не удалось загрузить шаблоны WhatsApp.');
    }
    setTemplates(result.data);
  }

  useEffect(() => {
    let cancelled = false;
    setTemplates(null);
    setSelectedId('');
    setParams([]);
    void fetchWaTemplates(channelId).then((result) => {
      if (cancelled) return;
      setTemplates(result.ok ? result.data : []);
      if (!result.ok) setError('Не удалось загрузить шаблоны WhatsApp.');
    });
    return () => {
      cancelled = true;
    };
  }, [channelId]);

  const approved = (templates ?? []).filter((t) => t.status === 'approved');
  const selected = approved.find((t) => t.id === selectedId) ?? null;
  const ready =
    selected !== null && params.length === selected.paramCount && params.every((p) => p.trim());

  async function send() {
    if (!selected || !ready || busy) return;
    setBusy(true);
    setError(null);
    const failure = await onSend(
      selected.id,
      params.map((p) => p.trim()),
    );
    setBusy(false);
    if (failure) return setError(failure);
    setSelectedId('');
    setParams([]);
  }

  return (
    <div className="flex flex-col gap-3 border-t border-line p-3">
      <p className="text-[12.5px] text-muted">
        Клиент писал больше 24 часов назад. WhatsApp разрешает написать ему только шаблоном, который
        одобрила Meta. Шаблон платный по тарифу Meta.
      </p>
      {templates === null ? (
        <p className="text-[13px] text-muted">Загружаем шаблоны…</p>
      ) : approved.length === 0 ? (
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
          <span>
            Одобренных шаблонов нет. Создайте шаблон в WhatsApp Manager и дождитесь проверки.
          </span>
          {canSync && (
            <Button variant="default" onClick={() => void refresh()}>
              Обновить из Meta
            </Button>
          )}
        </div>
      ) : (
        <>
          <label className="flex flex-col gap-1 text-[12.5px] font-medium">
            Шаблон
            <select
              value={selectedId}
              onChange={(e) => {
                const t = approved.find((x) => x.id === e.target.value);
                setSelectedId(e.target.value);
                setParams(Array.from({ length: t?.paramCount ?? 0 }, () => ''));
              }}
              className="min-h-[38px] rounded-control border border-line bg-panel px-2 text-[13px]"
            >
              <option value="">Выберите шаблон…</option>
              {approved.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.language})
                </option>
              ))}
            </select>
          </label>
          {selected && (
            <>
              {params.map((value, i) => (
                <label key={i} className="flex flex-col gap-1 text-[12.5px] font-medium">
                  {`Параметр {{${i + 1}}}`}
                  <input
                    value={value}
                    maxLength={1024}
                    onChange={(e) =>
                      setParams((list) => list.map((p, j) => (j === i ? e.target.value : p)))
                    }
                    className="min-h-[38px] rounded-control border border-line bg-panel px-2 text-[13px]"
                  />
                </label>
              ))}
              <p className="whitespace-pre-wrap rounded-[12px] bg-hover px-3 py-2 text-[13px]">
                {previewTemplate(selected.body, params) || `Шаблон ${selected.name}`}
              </p>
            </>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] text-bad" role={error ? 'alert' : undefined}>
              {error ?? ''}
            </span>
            <Button variant="primary" disabled={!ready || busy} onClick={() => void send()}>
              {busy ? 'Отправляем…' : 'Отправить шаблон'}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
