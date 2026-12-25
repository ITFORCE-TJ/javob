'use client';

import { type ContactDetail, type ContactDuplicate, type ConversationStatus } from '@javob/shared';
import { useCallback, useEffect, useState } from 'react';
import {
  type ContactPatch,
  deleteContact,
  fetchContact,
  mergeContact,
  updateContact,
} from '@/app/(app)/inbox/actions';
import { LocalTime } from '@/components/local-time';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Pill } from '@/components/ui/pill';
import { cn } from '@/lib/cn';
import { CHANNEL_COLORS, CHANNEL_NAMES } from '@/lib/inbox-format';
import { CustomerFields } from './customer-fields';
import { TagsEditor } from './tags-editor';

const SECTION = 'flex flex-col gap-2.5 border-b border-line px-5 py-4';
const SECTION_TITLE = 'text-[12px] font-semibold uppercase tracking-[0.05em] text-muted';

const STATUS_LABELS: Record<ConversationStatus, string> = {
  open: 'Открыт',
  pending: 'Ожидает',
  closed: 'Закрыт',
};

const SAVE_ERRORS: Record<string, string> = {
  VALIDATION_FAILED: 'Проверьте значения: телефон в формате +992…, теги до 40 символов',
  NOT_FOUND: 'Карточка клиента уже удалена',
  FORBIDDEN: 'Нет прав на это действие',
};

function ChannelMark({ type }: { type: keyof typeof CHANNEL_COLORS }) {
  return (
    <span
      aria-hidden="true"
      className="size-2.5 shrink-0 rounded-[3px]"
      style={{ background: CHANNEL_COLORS[type] }}
    />
  );
}

function dupName(d: ContactDuplicate): string {
  return d.name ?? d.phone ?? 'Без имени';
}

/** Full customer card: details, tags, channels, history, possible duplicates, deletion. */
export function CustomerCard({
  contactId,
  reloadKey,
  currentConversationId,
  canManage,
  suggestionsId,
  onLoadSuggestions,
  onSaved,
  onDeleted,
  onOpenConversation,
}: {
  contactId: string;
  /** Changes when the card should be fetched again (e.g. after a merge elsewhere). */
  reloadKey: number;
  currentConversationId: string;
  canManage: boolean;
  suggestionsId: string;
  onLoadSuggestions: () => void;
  onSaved: (contact: ContactDetail) => void;
  onDeleted: (contactId: string) => void;
  onOpenConversation: (conversationId: string) => void;
}) {
  const [contact, setContact] = useState<ContactDetail | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [merging, setMerging] = useState<ContactDuplicate | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const load = useCallback(async (id: string) => {
    const result = await fetchContact(id);
    if (!result.ok) {
      setLoadError(true);
      return;
    }
    setLoadError(false);
    setContact(result.data);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoadError(false);
    void fetchContact(contactId).then((result) => {
      if (cancelled) return;
      if (result.ok) setContact(result.data);
      else setLoadError(true);
    });
    return () => {
      cancelled = true;
    };
  }, [contactId, reloadKey]);

  async function save(patch: ContactPatch): Promise<string | null> {
    const result = await updateContact(contactId, patch);
    if (!result.ok) return SAVE_ERRORS[result.error.code] ?? 'Не удалось сохранить';
    setContact(result.data);
    onSaved(result.data);
    return null;
  }

  async function confirmMerge() {
    if (!merging) return;
    setDialogBusy(true);
    setDialogError(null);
    const result = await mergeContact(contactId, merging.id);
    setDialogBusy(false);
    if (!result.ok) {
      return setDialogError(
        result.error.code === 'NOT_FOUND'
          ? 'Другая карточка уже удалена или объединена'
          : 'Не удалось объединить карточки',
      );
    }
    setContact(result.data);
    onSaved(result.data);
    setMerging(null);
  }

  async function confirmDelete() {
    setDialogBusy(true);
    setDialogError(null);
    const result = await deleteContact(contactId);
    setDialogBusy(false);
    if (!result.ok && result.error.code !== 'NOT_FOUND') {
      return setDialogError(
        result.error.code === 'FORBIDDEN'
          ? 'Удалять могут владелец и администраторы'
          : 'Не удалось удалить',
      );
    }
    setDeleting(false);
    onDeleted(contactId);
  }

  if (!contact || contact.id !== contactId) {
    return (
      <div className="px-5 py-6 text-[13px] text-muted">
        {loadError ? (
          <span className="flex flex-col items-start gap-2">
            Не удалось загрузить карточку клиента
            <Button variant="default" onClick={() => void load(contactId)}>
              Повторить
            </Button>
          </span>
        ) : (
          'Загружаем карточку клиента…'
        )}
      </div>
    );
  }

  return (
    <>
      <section aria-label="Данные клиента" className={SECTION}>
        <CustomerFields contact={contact} onSave={save} />
      </section>

      <section className={SECTION}>
        <TagsEditor
          label="Теги клиента"
          tags={contact.tags}
          suggestionsId={suggestionsId}
          onFocus={onLoadSuggestions}
          onChange={(tags) => save({ tags })}
        />
      </section>

      <section aria-labelledby="contact-channels" className={SECTION}>
        <h3 id="contact-channels" className={SECTION_TITLE}>
          Каналы
        </h3>
        {contact.identities.length === 0 ? (
          <p className="text-[12.5px] text-muted">Нет подключённых каналов</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {contact.identities.map((identity) => (
              <li key={identity.id} className="flex items-center gap-2 text-[13px]">
                <ChannelMark type={identity.channel.type} />
                <span className="font-medium">{CHANNEL_NAMES[identity.channel.type]}</span>
                <span className="min-w-0 truncate text-muted">
                  {identity.profileName ?? identity.channel.name}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="contact-history" className={SECTION}>
        <h3 id="contact-history" className={SECTION_TITLE}>
          История диалогов
        </h3>
        <ul className="flex flex-col gap-1">
          {contact.conversations.map((c) => {
            const current = c.id === currentConversationId;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  disabled={current}
                  aria-current={current ? 'true' : undefined}
                  onClick={() => onOpenConversation(c.id)}
                  className={cn(
                    'flex min-h-[38px] w-full cursor-pointer items-center gap-2 rounded-control px-2 text-left text-[13px] hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ai/25 disabled:cursor-default',
                    current && 'bg-panel-2 hover:bg-panel-2',
                  )}
                >
                  <ChannelMark type={c.channel.type} />
                  <span className="min-w-0 flex-1 truncate">
                    {CHANNEL_NAMES[c.channel.type]}
                    {current && <span className="text-muted"> · сейчас открыт</span>}
                  </span>
                  <LocalTime
                    iso={c.lastMessageAt ?? c.createdAt}
                    format="date"
                    className="shrink-0 text-[12px] text-muted"
                  />
                  <Pill
                    tone={
                      c.status === 'closed' ? 'neutral' : c.mode === 'human' ? 'operator' : 'ai'
                    }
                  >
                    {STATUS_LABELS[c.status]}
                  </Pill>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {contact.duplicates.length > 0 && (
        <section aria-labelledby="contact-duplicates" className={SECTION}>
          <h3 id="contact-duplicates" className={SECTION_TITLE}>
            Похоже на этого клиента
          </h3>
          <ul className="flex flex-col gap-2">
            {contact.duplicates.map((d) => (
              <li
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line px-3 py-2"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-[13px] font-medium">{dupName(d)}</span>
                  <span className="flex items-center gap-1.5 text-[12px] text-muted">
                    {d.reason === 'phone' ? 'тот же телефон' : 'то же имя'}
                    {d.channelTypes.map((t) => (
                      <ChannelMark key={t} type={t} />
                    ))}
                  </span>
                </span>
                <Button
                  variant="default"
                  onClick={() => {
                    setDialogError(null);
                    setMerging(d);
                  }}
                >
                  Объединить
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {canManage && (
        <section className="px-5 py-4">
          <Button
            variant="danger"
            className="w-full"
            onClick={() => {
              setDialogError(null);
              setDeleting(true);
            }}
          >
            Удалить клиента и переписку
          </Button>
        </section>
      )}

      <ConfirmDialog
        open={merging !== null}
        title="Объединить карточки?"
        confirmLabel="Объединить"
        busy={dialogBusy}
        error={dialogError}
        onConfirm={() => void confirmMerge()}
        onCancel={() => setMerging(null)}
      >
        Каналы и диалоги карточки «{merging ? dupName(merging) : ''}» перейдут в эту карточку, а
        сама она будет удалена. Отменить объединение нельзя.
      </ConfirmDialog>
      <ConfirmDialog
        open={deleting}
        title="Удалить клиента и всю переписку?"
        confirmLabel="Удалить навсегда"
        danger
        busy={dialogBusy}
        error={dialogError}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleting(false)}
      >
        Будут удалены карточка «{contact.name ?? contact.phone ?? 'клиент'}», все диалоги клиента (
        {contact.conversations.length}) и сообщения во всех каналах. Это нельзя отменить.
        Используйте, когда клиент просит удалить свои данные.
      </ConfirmDialog>
    </>
  );
}
