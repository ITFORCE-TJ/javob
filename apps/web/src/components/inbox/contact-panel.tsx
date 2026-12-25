import { type ConversationDetail } from '@javob/shared';
import type React from 'react';
import { LocalTime } from '@/components/local-time';
import { Pill } from '@/components/ui/pill';
import { CHANNEL_NAMES, contactName, modePill } from '@/lib/inbox-format';
import { ContactAvatar } from './avatar';

/** Client card (right column). Tags, notes and the AI summary come in later weeks. */
export function ContactPanel({
  detail,
  myUserId,
  onAssign,
}: {
  detail: ConversationDetail | null;
  myUserId: string;
  onAssign: (assignee: 'me' | null) => void;
}) {
  if (!detail) return <aside className="hidden border-l border-line xl:block" />;
  const name = contactName(detail);
  const pill = modePill(detail.mode);
  const rows: [string, React.ReactNode][] = [
    ['Канал', `${CHANNEL_NAMES[detail.channel.type]} · ${detail.channel.name}`],
    ...(detail.contact.profileName
      ? ([['Профиль', detail.contact.profileName]] as [string, React.ReactNode][])
      : []),
    ...(detail.contact.phone
      ? ([['Телефон', detail.contact.phone]] as [string, React.ReactNode][])
      : []),
    ['Диалог начат', <LocalTime key="started" iso={detail.createdAt} format="date" />],
    [
      'Назначен',
      detail.assigneeId === null
        ? 'никому'
        : detail.assigneeId === myUserId
          ? 'вам'
          : 'другому оператору',
    ],
  ];
  return (
    <aside
      aria-label="Карточка клиента"
      className="hidden min-h-0 flex-col overflow-y-auto border-l border-line xl:flex"
    >
      <div className="flex flex-col items-center gap-2 border-b border-line px-5 py-6 text-center">
        <ContactAvatar name={name} size="lg" />
        <h2 className="font-display text-base font-semibold">{name}</h2>
        <Pill tone={pill.tone} dot>
          {pill.label}
        </Pill>
      </div>
      <dl className="flex flex-col gap-2.5 border-b border-line px-5 py-4 text-[13px]">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3">
            <dt className="text-muted">{label}</dt>
            <dd className="text-right">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="px-5 py-4">
        {detail.assigneeId === myUserId ? (
          <button
            type="button"
            onClick={() => onAssign(null)}
            className="w-full cursor-pointer rounded-control border border-line py-2 text-[13px] font-medium hover:bg-hover"
          >
            Снять с себя
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onAssign('me')}
            className="w-full cursor-pointer rounded-control border border-line py-2 text-[13px] font-medium hover:bg-hover"
          >
            Взять себе
          </button>
        )}
      </div>
    </aside>
  );
}
