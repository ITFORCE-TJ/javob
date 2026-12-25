'use client';

import { type ConversationFilter, type ConversationListItem } from '@javob/shared';
import { Pill } from '@/components/ui/pill';
import { cn } from '@/lib/cn';
import { LocalTime } from '@/components/local-time';
import { assigneeLabel, contactName, FILTER_TABS, modePill, previewText } from '@/lib/inbox-format';
import { ContactAvatar } from './avatar';

export function ConversationList({
  items,
  filter,
  selectedId,
  loading,
  hasMore,
  myUserId,
  memberNames,
  onFilter,
  onSelect,
  onMore,
}: {
  items: ConversationListItem[];
  filter: ConversationFilter;
  selectedId: string | null;
  loading: boolean;
  hasMore: boolean;
  myUserId: string;
  memberNames: ReadonlyMap<string, string>;
  onFilter: (filter: ConversationFilter) => void;
  onSelect: (id: string) => void;
  onMore: () => void;
}) {
  return (
    <section aria-label="Диалоги" className="flex min-h-0 flex-col border-line lg:border-r">
      <div className="flex flex-col gap-3 px-4 pb-3 pt-4">
        <h2 className="font-display text-base font-semibold">Диалоги</h2>
        <div
          role="tablist"
          aria-label="Фильтр диалогов"
          className="grid grid-cols-5 gap-0.5 rounded-control bg-hover p-1"
        >
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={filter === tab.value}
              onClick={() => onFilter(tab.value)}
              className={cn(
                'min-h-[32px] cursor-pointer rounded-[8px] px-0.5 text-[12px] font-medium text-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ai/25',
                filter === tab.value && 'bg-panel text-text shadow-card',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>
      <ul
        className={cn(
          'flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-3',
          loading && 'opacity-60',
        )}
      >
        {items.length === 0 && !loading && (
          <li className="px-3 py-10 text-center text-[13px] text-muted">
            В этом списке пока пусто
          </li>
        )}
        {items.map((item) => {
          const name = contactName(item);
          const pill = modePill(item.mode);
          const selected = item.id === selectedId;
          const assignee = assigneeLabel(item.assigneeId, myUserId, memberNames);
          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onSelect(item.id)}
                aria-current={selected ? 'true' : undefined}
                className={cn(
                  'flex w-full cursor-pointer gap-3 rounded-[12px] border border-transparent px-3 py-3 text-left transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ai/25',
                  selected && 'border-line bg-panel-2',
                )}
              >
                <ContactAvatar name={name} channel={item.channel.type} />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[13.5px] font-semibold">{name}</span>
                    <LocalTime
                      iso={item.lastMessageAt}
                      className="shrink-0 text-[11.5px] text-muted"
                    />
                  </span>
                  <span className="truncate text-[12.5px] text-muted">{previewText(item)}</span>
                  {item.tags.length > 0 && (
                    <span className="flex flex-wrap gap-1" aria-label="Теги">
                      {item.tags.slice(0, 3).map((tag) => (
                        <span
                          key={tag}
                          className="max-w-[110px] truncate rounded-full border border-line px-1.5 text-[11px] leading-[18px] text-muted"
                        >
                          {tag}
                        </span>
                      ))}
                      {item.tags.length > 3 && (
                        <span className="text-[11px] leading-[18px] text-muted">
                          +{item.tags.length - 3}
                        </span>
                      )}
                    </span>
                  )}
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Pill tone={pill.tone}>{pill.label}</Pill>
                      {assignee && (
                        <span className="truncate text-[11.5px] text-op-ink">Ведёт {assignee}</span>
                      )}
                    </span>
                    {item.unreadCount > 0 && (
                      <span
                        className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-btn px-1.5 text-[11px] font-semibold text-btn-text"
                        aria-label={`Непрочитанных: ${item.unreadCount}`}
                      >
                        {item.unreadCount}
                      </span>
                    )}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
        {hasMore && (
          <li className="px-2 pt-2">
            <button
              type="button"
              onClick={onMore}
              disabled={loading}
              className="w-full cursor-pointer rounded-control py-2 text-[12.5px] font-medium text-muted hover:bg-hover disabled:opacity-50"
            >
              Показать ещё
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}
