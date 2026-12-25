'use client';

import { type KbDocumentItem, type KbSearchResult } from '@javob/shared';
import { type FormEvent, useEffect, useState } from 'react';
import {
  addTextDocument,
  addUrlDocument,
  deleteDocument,
  fetchDocuments,
  reindexDocument,
  searchKnowledge,
  uploadDocument,
} from '@/app/(app)/knowledge/actions';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Pill } from '@/components/ui/pill';
import { TextAreaField } from '@/components/ui/textarea-field';
import { LocalTime } from '@/components/local-time';
import { cn } from '@/lib/cn';

type Tab = 'file' | 'text' | 'url';

const ERRORS: Record<string, string> = {
  UNSUPPORTED_FILE:
    'Этот файл не прочитать. Подходят PDF с текстом, DOCX, TXT, MD, CSV, HTML до 10 МБ.',
  URL_NOT_ALLOWED: 'Этот адрес нельзя загрузить: нужен публичный сайт http или https.',
  NOT_CONFIGURED: 'Поиск по базе знаний не настроен на сервере (EMBEDDINGS_PROVIDER).',
  FORBIDDEN: 'Добавлять документы могут владелец и администраторы.',
  VALIDATION_FAILED: 'Проверьте поля.',
};

const SOURCE_LABELS = { file: 'Файл', url: 'Сайт', text: 'Текст' } as const;

function StatusPill({ doc }: { doc: KbDocumentItem }) {
  if (doc.status === 'ready')
    return (
      <Pill tone="ai" dot>
        Готов · {doc.chunksCount} фрагм.
      </Pill>
    );
  if (doc.status === 'error')
    return (
      <Pill tone="bad" dot>
        Ошибка
      </Pill>
    );
  return <Pill dot>Обрабатывается…</Pill>;
}

/** Documents the AI answers from: upload, status, re-index, delete, and a search check. */
export function KnowledgeManager({
  initial,
  canEdit,
  available,
}: {
  initial: KbDocumentItem[];
  canEdit: boolean;
  available: boolean;
}) {
  const [docs, setDocs] = useState(initial);
  const [tab, setTab] = useState<Tab>('file');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<KbSearchResult | null>(null);
  const processing = docs.some((d) => d.status === 'processing');

  // Indexing runs in the background: refresh the list while something is processing.
  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(() => {
      void fetchDocuments().then((r) => r.ok && setDocs(r.data));
    }, 2500);
    return () => clearInterval(timer);
  }, [processing]);

  async function add(work: () => ReturnType<typeof addTextDocument>, form: HTMLFormElement) {
    setBusy(true);
    setError(null);
    const result = await work();
    setBusy(false);
    if (!result.ok) return setError(ERRORS[result.error.code] ?? 'Не удалось добавить документ.');
    setDocs((list) => [result.data, ...list.filter((d) => d.id !== result.data.id)]);
    form.reset();
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const title = String(data.get('title') ?? '').trim();
    if (tab === 'file') void add(() => uploadDocument(data), form);
    if (tab === 'text')
      void add(() => addTextDocument(title, String(data.get('text') ?? '')), form);
    if (tab === 'url')
      void add(() => addUrlDocument(String(data.get('url') ?? '').trim(), title), form);
  }

  async function reindex(doc: KbDocumentItem) {
    const result = await reindexDocument(doc.id);
    if (result.ok) setDocs((list) => list.map((d) => (d.id === doc.id ? result.data : d)));
  }

  async function remove(doc: KbDocumentItem) {
    if (!window.confirm(`Удалить «${doc.title}» из базы знаний?`)) return;
    const result = await deleteDocument(doc.id);
    if (result.ok) setDocs((list) => list.filter((d) => d.id !== doc.id));
  }

  async function runSearch(event: FormEvent) {
    event.preventDefault();
    if (!query.trim()) return;
    const result = await searchKnowledge(query.trim());
    setSearch(result.ok ? result.data : null);
    if (!result.ok) setError(ERRORS[result.error.code] ?? 'Поиск не удался.');
  }

  return (
    <div className="flex flex-col gap-4">
      {!available && (
        <p
          role="status"
          className="rounded-card border border-line bg-op-soft px-4 py-3 text-[13px] text-op-ink"
        >
          Поиск по базе знаний не подключён на сервере. Администратор сервера указывает ключ Voyage
          (EMBEDDINGS_PROVIDER=voyage), после этого документы можно добавлять.
        </p>
      )}
      {canEdit && available && (
        <Card className="flex flex-col gap-4 p-5">
          <div className="flex flex-col gap-1">
            <h2 className="font-display text-base font-semibold">Добавить документ</h2>
            <p className="text-[13px] text-muted">
              Прайс, условия доставки, ответы на частые вопросы. AI отвечает только по тому, что
              здесь есть.
            </p>
          </div>
          <div
            role="tablist"
            aria-label="Источник"
            className="flex w-fit gap-1 rounded-control bg-hover p-1"
          >
            {(['file', 'text', 'url'] as Tab[]).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={cn(
                  'min-h-[32px] cursor-pointer rounded-[8px] px-3 text-[13px] font-medium text-muted',
                  tab === t && 'bg-panel text-text shadow-card',
                )}
              >
                {t === 'file' ? 'Файл' : t === 'text' ? 'Текст' : 'Сайт'}
              </button>
            ))}
          </div>
          <form onSubmit={onSubmit} className="flex flex-col gap-3">
            <Field
              name="title"
              label="Название"
              maxLength={200}
              required={tab === 'text'}
              placeholder={tab === 'text' ? 'Например: Доставка' : 'Необязательно'}
            />
            {tab === 'file' && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="kb-file" className="text-[13px] font-medium">
                  Файл
                </label>
                <input
                  id="kb-file"
                  name="file"
                  type="file"
                  required
                  accept=".pdf,.docx,.txt,.md,.csv,.html,.htm"
                  className="text-[13px] file:mr-3 file:min-h-[38px] file:cursor-pointer file:rounded-control file:border file:border-line file:bg-panel file:px-3.5 file:text-[13px] file:font-medium file:text-text"
                />
                <p className="text-xs text-muted">
                  PDF с текстом, DOCX, TXT, MD, CSV или HTML, до 10 МБ.
                </p>
              </div>
            )}
            {tab === 'text' && (
              <TextAreaField name="text" label="Текст" required rows={8} maxLength={400000} />
            )}
            {tab === 'url' && (
              <Field
                name="url"
                type="url"
                label="Адрес страницы"
                required
                placeholder="https://example.tj/delivery"
                hint="Страница загружается заново при каждом «Обновить»."
              />
            )}
            <div className="flex items-center gap-3">
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? 'Загружаем…' : 'Добавить'}
              </Button>
              {error && (
                <span role="alert" className="text-[12.5px] text-bad">
                  {error}
                </span>
              )}
            </div>
          </form>
        </Card>
      )}

      <Card className="flex flex-col">
        <div className="border-b border-line px-5 py-4">
          <h2 className="font-display text-base font-semibold">Документы</h2>
        </div>
        {docs.length === 0 ? (
          <p className="px-5 py-6 text-[13px] text-muted">Документов пока нет.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {docs.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-[14px] font-semibold">{d.title}</span>
                  <span className="truncate text-[12.5px] text-muted">
                    {SOURCE_LABELS[d.sourceType]}
                    {d.sourceRef ? ` · ${d.sourceRef}` : ''} · добавлен{' '}
                    <LocalTime iso={d.createdAt} />
                  </span>
                  {d.status === 'error' && d.error && (
                    <span className="text-[12.5px] text-bad">{d.error}</span>
                  )}
                </div>
                <StatusPill doc={d} />
                {canEdit && (
                  <div className="flex gap-2">
                    <Button
                      variant="default"
                      disabled={d.status === 'processing' || !available}
                      onClick={() => void reindex(d)}
                    >
                      Обновить
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => void remove(d)}
                      aria-label={`Удалить ${d.title}`}
                    >
                      Удалить
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {canEdit && available && (
        <Card className="flex flex-col gap-3 p-5">
          <div className="flex flex-col gap-1">
            <h2 className="font-display text-base font-semibold">Проверить поиск</h2>
            <p className="text-[13px] text-muted">
              Напишите вопрос как клиент: увидите, какие фрагменты найдёт AI.
            </p>
          </div>
          <form onSubmit={runSearch} className="flex flex-wrap items-end gap-2">
            <div className="min-w-[240px] flex-1">
              <Field
                label="Вопрос"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Сколько стоит доставка?"
              />
            </div>
            <Button type="submit" variant="default">
              Найти
            </Button>
          </form>
          {search && (
            <ol className="flex flex-col gap-2">
              {search.hits.length === 0 && (
                <li className="text-[13px] text-muted">
                  Ничего не найдено: AI передаст такой вопрос оператору.
                </li>
              )}
              {search.hits.map((h) => (
                <li
                  key={h.chunkId}
                  className={cn(
                    'flex flex-col gap-1 rounded-control border px-3 py-2',
                    h.score >= search.minScore
                      ? 'border-ai/40 bg-ai-soft'
                      : 'border-line opacity-70',
                  )}
                >
                  <span className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
                    <span className="font-semibold text-text">{h.documentTitle}</span>
                    <span className="tabular-nums">сходство {h.score.toFixed(2)}</span>
                    {h.score < search.minScore && (
                      <span>ниже порога {search.minScore}, AI его не возьмёт</span>
                    )}
                  </span>
                  <span className="line-clamp-3 whitespace-pre-wrap text-[13px]">{h.content}</span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      )}
    </div>
  );
}
