'use client';

import { type ConversationDetail } from '@javob/shared';
import { type FormEvent, type KeyboardEvent, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { TemplateComposer } from './template-composer';

type Tab = 'reply' | 'note';

/**
 * Bottom of the chat: a reply to the customer or an internal note. When someone else leads the
 * conversation, the reply part says who and lets owners and admins take it.
 */
export function Composer({
  detail,
  blockedReason,
  assignedToOther,
  canTake,
  canManageChannels,
  onTake,
  onSend,
  onSendTemplate,
  onAddNote,
}: {
  detail: ConversationDetail;
  blockedReason: string | null;
  /** Name of the colleague who leads the conversation, or null. */
  assignedToOther: string | null;
  canTake: boolean;
  canManageChannels: boolean;
  onTake: () => void;
  onSend: (text: string) => Promise<string | null>;
  onSendTemplate: (templateId: string, params: string[]) => Promise<string | null>;
  onAddNote: (text: string) => Promise<string | null>;
}) {
  const [tab, setTab] = useState<Tab>('reply');
  const [reply, setReply] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setReply('');
    setNote('');
    setError(null);
    setTab('reply');
  }, [detail.id]);

  const isNote = tab === 'note';
  const text = isNote ? note : reply;
  const replyBlocked = !isNote && Boolean(blockedReason);
  const useTemplate = !isNote && detail.needsTemplate && detail.status !== 'closed';

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const value = text.trim();
    if (!value || busy || replyBlocked) return;
    setBusy(true);
    setError(null);
    const failure = await (isNote ? onAddNote(value) : onSend(value));
    setBusy(false);
    if (failure) return setError(failure);
    if (isNote) setNote('');
    else setReply('');
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
  }

  const tabs = (
    <div role="tablist" aria-label="Что написать" className="flex gap-1 px-3 pt-2">
      {(
        [
          ['reply', 'Ответ клиенту'],
          ['note', 'Заметка'],
        ] as const
      ).map(([value, label]) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={tab === value}
          onClick={() => {
            setTab(value);
            setError(null);
          }}
          className={cn(
            'min-h-[32px] cursor-pointer rounded-[8px] px-2.5 text-[12.5px] font-medium text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ai/25',
            tab === value && value === 'reply' && 'bg-hover text-text',
            tab === value && value === 'note' && 'bg-op-soft text-op-ink',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );

  if (!isNote && assignedToOther) {
    return (
      <div className="border-t border-line">
        {tabs}
        <div className="m-3 mt-2 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-line bg-panel-2 px-3.5 py-3">
          <p className="text-[13px]">
            Диалог ведёт <span className="font-semibold">{assignedToOther}</span>
            {!canTake && (
              <span className="block text-[12px] text-muted">
                Оставьте заметку, если хотите что-то подсказать
              </span>
            )}
          </p>
          {canTake && (
            <Button variant="default" onClick={onTake}>
              Забрать себе
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (useTemplate) {
    return (
      <div className="border-t border-line">
        {tabs}
        <TemplateComposer
          channelId={detail.channel.id}
          canSync={canManageChannels}
          onSend={onSendTemplate}
        />
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="border-t border-line">
      {tabs}
      <div className="p-3 pt-2">
        <label htmlFor="composer-text" className="sr-only">
          {isNote ? 'Заметка для сотрудников' : 'Ответ клиенту'}
        </label>
        <div
          className={cn(
            'flex flex-col gap-2 rounded-[12px] border px-3 py-2 focus-within:ring-2',
            isNote
              ? 'border-dashed border-op bg-op-soft/40 focus-within:ring-op/30'
              : 'border-line bg-panel focus-within:border-ai focus-within:ring-ai/25',
          )}
        >
          <textarea
            id="composer-text"
            rows={2}
            value={text}
            maxLength={isNote ? 4000 : 4096}
            disabled={replyBlocked}
            onChange={(e) => (isNote ? setNote(e.target.value) : setReply(e.target.value))}
            onKeyDown={onKeyDown}
            placeholder={
              isNote
                ? 'Заметка для коллег… Enter сохранит'
                : (blockedReason ?? 'Напишите ответ… Enter отправит, Shift+Enter перенесёт строку')
            }
            className="min-h-[44px] resize-none bg-transparent text-[13.5px] text-text outline-none placeholder:text-muted disabled:cursor-not-allowed"
          />
          <div className="flex items-center justify-between gap-2">
            <span
              className={cn(
                'text-[12px]',
                error ? 'text-bad' : isNote ? 'text-op-ink' : 'text-muted',
              )}
              role={error ? 'alert' : undefined}
            >
              {error ??
                (isNote
                  ? 'Видно только сотрудникам, клиент заметку не получит'
                  : blockedReason
                    ? ''
                    : detail.mode === 'ai'
                      ? 'Ваш ответ переключит диалог на вас'
                      : 'Ответ уйдёт клиенту от имени компании')}
            </span>
            <Button
              type="submit"
              variant={isNote ? 'default' : 'primary'}
              disabled={!text.trim() || busy || replyBlocked}
            >
              {busy
                ? isNote
                  ? 'Сохраняем…'
                  : 'Отправляем…'
                : isNote
                  ? 'Сохранить заметку'
                  : 'Отправить'}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
}
