'use client';

import { type ContactDetail, type ConversationDetail } from '@javob/shared';
import { Button } from '@/components/ui/button';
import { Pill } from '@/components/ui/pill';
import { cn } from '@/lib/cn';
import { CHANNEL_NAMES, contactName, modePill } from '@/lib/inbox-format';
import { ContactAvatar } from './avatar';
import { CustomerCard } from './customer-card';
import { TagsEditor } from './tags-editor';

/** Right column: conversation tags and the full customer card. */
export function ContactPanel({
  detail,
  visible,
  canManage,
  reloadKey,
  suggestionsId,
  onLoadSuggestions,
  onHide,
  onTags,
  onContactSaved,
  onContactDeleted,
  onOpenConversation,
}: {
  detail: ConversationDetail | null;
  /** Narrow screens show the card in place of the chat. */
  visible: boolean;
  canManage: boolean;
  reloadKey: number;
  suggestionsId: string;
  onLoadSuggestions: () => void;
  onHide: () => void;
  onTags: (tags: string[]) => Promise<string | null>;
  onContactSaved: (contact: ContactDetail) => void;
  onContactDeleted: (contactId: string) => void;
  onOpenConversation: (conversationId: string) => void;
}) {
  if (!detail) return <aside className="hidden border-l border-line xl:block" />;
  const name = contactName(detail);
  const pill = modePill(detail.mode);
  return (
    <aside
      aria-label="Карточка клиента"
      className={cn(
        'min-h-0 flex-col overflow-y-auto border-line xl:flex xl:border-l',
        visible ? 'flex' : 'hidden',
      )}
    >
      <div className="flex items-center gap-2 border-b border-line px-4 py-3 xl:hidden">
        <Button variant="ghost" onClick={onHide}>
          ← К диалогу
        </Button>
      </div>
      <div className="flex flex-col items-center gap-2 border-b border-line px-5 py-6 text-center">
        <ContactAvatar name={name} size="lg" />
        <h2 className="font-display text-base font-semibold">{name}</h2>
        <span className="text-[12px] text-muted">
          {CHANNEL_NAMES[detail.channel.type]} · {detail.channel.name}
        </span>
        <Pill tone={pill.tone} dot>
          {pill.label}
        </Pill>
      </div>
      <section className="flex flex-col gap-2.5 border-b border-line px-5 py-4">
        <TagsEditor
          label="Теги диалога"
          tags={detail.tags}
          suggestionsId={suggestionsId}
          onFocus={onLoadSuggestions}
          onChange={onTags}
        />
      </section>
      <CustomerCard
        contactId={detail.contact.id}
        reloadKey={reloadKey}
        currentConversationId={detail.id}
        canManage={canManage}
        suggestionsId={suggestionsId}
        onLoadSuggestions={onLoadSuggestions}
        onSaved={onContactSaved}
        onDeleted={onContactDeleted}
        onOpenConversation={onOpenConversation}
      />
    </aside>
  );
}
