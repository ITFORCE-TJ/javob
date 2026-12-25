'use client';

import {
  type ConversationDetail,
  type ConversationMode,
  type ConversationNoteItem,
  type MessageItem,
  type NormalizedAttachment,
  type OutboundAttachment,
  type TeamMember,
  type UserRole,
} from '@javob/shared';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import {
  assigneeLabel,
  CHANNEL_NAMES,
  contactName,
  HANDOFF_REASON_LABELS,
  mergeTimeline,
  MODE_OPTIONS,
  sendErrorText,
  visibleNotes,
} from '@/lib/inbox-format';
import { LocalTime } from '@/components/local-time';
import { AssigneeControl } from './assignee-control';
import { ContactAvatar } from './avatar';
import { Composer } from './composer';
import { NoteItem } from './note-item';

const ATTACHMENT_LABELS: Record<string, string> = {
  image: 'Фото',
  video: 'Видео',
  audio: 'Аудио',
  document: 'Документ',
  sticker: 'Стикер',
  other: 'Файл',
};

function Attachments({ items }: { items: (NormalizedAttachment | OutboundAttachment)[] }) {
  if (!items.length) return null;
  return (
    <span className="flex flex-wrap gap-1.5">
      {items.map((a, i) => {
        const label = `${ATTACHMENT_LABELS[a.type] ?? 'Файл'}${a.fileName ? `: ${a.fileName}` : ''}`;
        return 'url' in a ? (
          <a
            key={i}
            href={a.url}
            target="_blank"
            rel="noreferrer noopener"
            className="rounded-[8px] bg-hover px-2 py-1 text-[12px] font-medium underline underline-offset-2"
          >
            {label}
          </a>
        ) : (
          <span key={i} className="rounded-[8px] bg-hover px-2 py-1 text-[12px] font-medium">
            {label}
          </span>
        );
      })}
    </span>
  );
}

function statusText(m: MessageItem): string | null {
  if (m.direction !== 'out') return null;
  if (m.deliveryStatus === 'pending') return 'отправляется…';
  if (m.deliveryStatus === 'failed') return `не доставлено: ${sendErrorText(m.errorCode)}`;
  if (m.deliveryStatus === 'read') return 'прочитано';
  return 'отправлено';
}

function Bubble({
  message,
  name,
  memberNames,
}: {
  message: MessageItem;
  name: string;
  memberNames: ReadonlyMap<string, string>;
}) {
  const incoming = message.direction === 'in';
  const status = statusText(message);
  const author =
    message.senderType === 'ai'
      ? 'AI-ассистент'
      : message.senderType === 'operator'
        ? ((message.senderUserId && memberNames.get(message.senderUserId)) ?? 'Оператор')
        : null;
  return (
    <li className={cn('flex items-end gap-2', incoming ? 'justify-start' : 'justify-end')}>
      {incoming && <ContactAvatar name={name} size="sm" />}
      <div
        className={cn('flex max-w-[78%] flex-col gap-1', incoming ? 'items-start' : 'items-end')}
      >
        <div
          className={cn(
            'flex flex-col gap-2 whitespace-pre-wrap break-words rounded-[14px] border px-3.5 py-2.5 text-[13.5px] leading-relaxed',
            incoming ? 'border-line bg-panel-2' : 'border-transparent',
            !incoming && message.senderType === 'ai' && 'bg-ai-soft text-text',
            !incoming && message.senderType !== 'ai' && 'bg-op-soft text-text',
            message.deliveryStatus === 'failed' && 'border-bad',
          )}
        >
          {message.text && <span>{message.text}</span>}
          <Attachments items={message.attachments} />
        </div>
        <span
          className={cn(
            'px-1 text-[11px] text-muted',
            message.deliveryStatus === 'failed' && 'font-medium text-bad',
          )}
        >
          {author && `${author} · `}
          <LocalTime iso={message.createdAt} />
          {status && ` · ${status}`}
        </span>
      </div>
    </li>
  );
}

/** The AI's suggested reply in draft mode: send it, edit it first, or throw it away. */
function DraftCard({
  draft,
  disabled,
  onSend,
  onReject,
}: {
  draft: MessageItem;
  disabled: boolean;
  onSend: (text?: string) => Promise<string | null>;
  onReject: () => Promise<string | null>;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(draft.text ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEditing(false);
    setValue(draft.text ?? '');
    setError(null);
  }, [draft.id, draft.text]);

  async function run(work: () => Promise<string | null>) {
    setBusy(true);
    setError(null);
    const failure = await work();
    setBusy(false);
    if (failure) setError(failure);
  }

  return (
    <section
      aria-label="Черновик AI"
      className="mx-3 mb-2 flex flex-col gap-2 rounded-[12px] border border-ai/40 bg-ai-soft px-3.5 py-3"
    >
      <span className="text-[12px] font-semibold text-ai-ink">
        Черновик AI · клиент его ещё не видит
      </span>
      {editing ? (
        <>
          <label htmlFor="draft-edit" className="sr-only">
            Текст черновика
          </label>
          <textarea
            id="draft-edit"
            rows={3}
            value={value}
            maxLength={4096}
            onChange={(e) => setValue(e.target.value)}
            className="min-h-[64px] resize-y rounded-[10px] border border-line bg-panel px-3 py-2 text-[13.5px] text-text outline-none focus-visible:border-ai focus-visible:ring-2 focus-visible:ring-ai/25"
          />
        </>
      ) : (
        <p className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed">
          {draft.text}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="ai"
          disabled={disabled || busy || (editing && !value.trim())}
          onClick={() => void run(() => onSend(editing ? value.trim() : undefined))}
        >
          Отправить
        </Button>
        {!editing && (
          <Button variant="default" disabled={busy} onClick={() => setEditing(true)}>
            Изменить
          </Button>
        )}
        <Button variant="ghost" disabled={busy} onClick={() => void run(onReject)}>
          Отклонить
        </Button>
        {error && (
          <span role="alert" className="text-[12px] text-bad">
            {error}
          </span>
        )}
      </div>
    </section>
  );
}

export function ChatPanel({
  detail,
  messages,
  notes,
  members,
  memberNames,
  me,
  hasOlder,
  loading,
  onBack,
  onShowCard,
  onAssign,
  onAddNote,
  onDeleteNote,
  onSend,
  onSendDraft,
  onRejectDraft,
  onSendTemplate,
  canManageChannels,
  onMode,
  onClose,
  onOlder,
}: {
  detail: ConversationDetail | null;
  messages: MessageItem[];
  notes: ConversationNoteItem[];
  members: TeamMember[];
  memberNames: ReadonlyMap<string, string>;
  me: { id: string; role: UserRole };
  hasOlder: boolean;
  loading: boolean;
  onBack: () => void;
  /** Narrow screens: show the client card in place of the chat. */
  onShowCard: () => void;
  onAssign: (assignee: string | null) => void;
  onAddNote: (text: string) => Promise<string | null>;
  onDeleteNote: (noteId: string) => Promise<string | null>;
  onSend: (text: string) => Promise<string | null>;
  onSendDraft: (text?: string) => Promise<string | null>;
  onRejectDraft: () => Promise<string | null>;
  /** WhatsApp after 24 hours: send an approved template. */
  onSendTemplate: (templateId: string, params: string[]) => Promise<string | null>;
  /** Owners and admins may refresh templates from Meta. */
  canManageChannels: boolean;
  onMode: (mode: ConversationMode) => void;
  onClose: () => void;
  onOlder: () => void;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  const sent = messages.filter((m) => !m.isDraft);
  const draft = messages.filter((m) => m.isDraft).at(-1) ?? null;
  const timeline = mergeTimeline(sent, visibleNotes(notes, sent[0]?.createdAt ?? null, hasOlder));
  const lastId = timeline.at(-1)?.id;

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastId, detail?.id]);

  if (!detail) {
    return (
      <section className="hidden min-h-0 flex-col items-center justify-center gap-2 p-10 text-center lg:flex">
        <h2 className="font-display text-lg font-semibold">Выберите диалог</h2>
        <p className="max-w-xs text-[13px] text-muted">
          Сообщения клиентов появляются здесь сразу, как только они пишут в подключённый канал.
        </p>
      </section>
    );
  }

  const name = contactName(detail);
  const closed = detail.status === 'closed';
  const blockedReason = closed
    ? 'Диалог закрыт'
    : !detail.canReply
      ? detail.channel.type === 'messenger' || detail.channel.type === 'instagram'
        ? 'Клиент писал больше 7 дней назад: канал не позволяет ответить, пока он не напишет снова'
        : 'Клиент писал больше 24 часов назад: этот канал не позволяет ответить сейчас'
      : null;
  const canManage = me.role !== 'operator';
  const assignedToOther =
    detail.assigneeId && detail.assigneeId !== me.id
      ? assigneeLabel(detail.assigneeId, me.id, memberNames)
      : null;

  return (
    <section aria-label={`Диалог: ${name}`} className="flex min-h-0 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
        <Button
          variant="ghost"
          icon
          className="lg:hidden"
          aria-label="К списку диалогов"
          onClick={onBack}
        >
          ←
        </Button>
        <ContactAvatar name={name} channel={detail.channel.type} />
        <div className="flex min-w-[150px] flex-1 flex-col">
          <span className="truncate text-[14px] font-semibold">{name}</span>
          <span className="truncate text-[12px] text-muted">
            {CHANNEL_NAMES[detail.channel.type]} · {detail.channel.name}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AssigneeControl
            assigneeId={detail.assigneeId}
            members={members}
            me={me}
            disabled={closed}
            onAssign={onAssign}
          />
          <div
            role="radiogroup"
            aria-label="Кто отвечает"
            className="flex gap-1 rounded-control bg-hover p-1"
          >
            {MODE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={detail.mode === option.value}
                disabled={closed}
                onClick={() => onMode(option.value)}
                className={cn(
                  'min-h-[30px] cursor-pointer rounded-[8px] px-2.5 text-[12.5px] font-medium text-muted disabled:cursor-not-allowed',
                  detail.mode === option.value && option.value === 'human' && 'bg-op text-white',
                  detail.mode === option.value && option.value !== 'human' && 'bg-ai text-on-ai',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
          {!closed && (
            <Button variant="default" onClick={onClose} title="Закрыть диалог">
              Закрыть
            </Button>
          )}
          <Button variant="default" className="xl:hidden" onClick={onShowCard}>
            Клиент
          </Button>
        </div>
      </header>

      {detail.handoff && !closed && (
        <p
          role="status"
          className="border-b border-line bg-op-soft px-4 py-2 text-[12.5px] text-op-ink"
        >
          <span className="font-semibold">AI передал диалог:</span>{' '}
          {HANDOFF_REASON_LABELS[detail.handoff.reason]}
          {detail.handoff.details ? `. ${detail.handoff.details}` : ''}
        </p>
      )}
      {!detail.handoff && detail.mode === 'ai' && !closed && (
        <p className="border-b border-line bg-ai-soft px-4 py-2 text-[12.5px] text-ai-ink">
          AI отвечает клиенту сам. Если вы напишете, диалог перейдёт к вам.
        </p>
      )}
      {!detail.handoff && detail.mode === 'ai_draft' && !closed && (
        <p className="border-b border-line bg-ai-soft px-4 py-2 text-[12.5px] text-ai-ink">
          AI готовит черновики, клиент получает только то, что вы отправите.
        </p>
      )}
      {detail.humanAgentWindow && detail.canReply && !closed && (
        <p className="border-b border-line bg-op-soft px-4 py-2 text-[12.5px] text-op-ink">
          Прошло больше 24 часов: AI больше не отвечает, а оператор может ответить ещё до{' '}
          {new Date(detail.replyWindowClosesAt ?? Date.now()).toLocaleString('ru-RU', {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          })}
          .
        </p>
      )}
      {detail.replyWindowClosesAt && detail.canReply && !detail.humanAgentWindow && (
        <p className="border-b border-line px-4 py-2 text-[12px] text-muted">
          Ответить можно до{' '}
          {new Date(detail.replyWindowClosesAt).toLocaleString('ru-RU', {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          })}
          : потом канал не позволит написать первым.
        </p>
      )}

      <ol
        ref={listRef}
        aria-live="polite"
        className={cn(
          'flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4',
          loading && 'opacity-60',
        )}
      >
        {hasOlder && (
          <li className="flex justify-center">
            <button
              type="button"
              onClick={onOlder}
              className="cursor-pointer rounded-full bg-hover px-3 py-1 text-[12px] font-medium text-muted"
            >
              Загрузить раньше
            </button>
          </li>
        )}
        {timeline.map((item) =>
          item.kind === 'message' ? (
            <Bubble key={item.id} message={item.message} name={name} memberNames={memberNames} />
          ) : (
            <NoteItem
              key={item.id}
              note={item.note}
              canDelete={canManage || item.note.authorId === me.id}
              onDelete={onDeleteNote}
            />
          ),
        )}
      </ol>

      {draft && !closed && (
        <DraftCard
          draft={draft}
          disabled={Boolean(blockedReason) || Boolean(assignedToOther)}
          onSend={onSendDraft}
          onReject={onRejectDraft}
        />
      )}

      <Composer
        detail={detail}
        blockedReason={blockedReason}
        assignedToOther={closed ? null : assignedToOther}
        canTake={canManage}
        canManageChannels={canManageChannels}
        onTake={() => onAssign('me')}
        onSend={onSend}
        onSendTemplate={onSendTemplate}
        onAddNote={onAddNote}
      />
    </section>
  );
}
