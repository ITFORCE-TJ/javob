import {
  CONVERSATION_FILTERS,
  type ConversationDetail,
  type ConversationFilter,
  type ConversationPage,
  type MessagePage,
} from '@javob/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { InboxClient, type InboxInitial } from '@/components/inbox/inbox-client';
import { PageHeader } from '@/components/page-header';
import { Card } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';
import { ApiError } from '@/lib/api';
import { getMe } from '@/lib/me';
import { serverApi } from '@/lib/session';

export const metadata: Metadata = { title: 'Inbox' };

function parseFilter(value: string | string[] | undefined): ConversationFilter {
  return (CONVERSATION_FILTERS as readonly string[]).includes(String(value))
    ? (value as ConversationFilter)
    : 'all';
}

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const filter = parseFilter(params.filter);
  const me = await getMe();
  const [page, channels] = await Promise.all([
    serverApi<ConversationPage>(`/conversations?filter=${filter}`),
    serverApi<{ id: string }[]>('/channels'),
  ]);

  if (channels.length === 0 && page.items.length === 0 && filter === 'all') {
    return (
      <>
        <PageHeader title="Inbox" subtitle="Все каналы в одной ленте" />
        <Card className="flex min-h-[560px] flex-col items-center justify-center gap-4 p-10 text-center">
          <div className="flex gap-2">
            <Pill tone="ai" dot>
              AI отвечает
            </Pill>
            <Pill tone="operator" dot>
              Ждёт оператора
            </Pill>
          </div>
          <h2 className="font-display text-xl font-semibold">Диалогов пока нет</h2>
          <p className="max-w-md text-[13.5px] text-muted">
            Подключите Telegram, и сообщения клиентов появятся здесь. WhatsApp, Instagram и
            Messenger подключатся на следующем этапе.
          </p>
          <Link
            href="/channels/telegram"
            className="inline-flex min-h-[38px] items-center rounded-control border border-btn bg-btn px-3.5 text-[13px] font-medium text-btn-text hover:opacity-90"
          >
            Подключить Telegram
          </Link>
        </Card>
      </>
    );
  }

  const wanted = typeof params.c === 'string' ? params.c : page.items[0]?.id;
  let selected: InboxInitial['selected'] = null;
  if (wanted) {
    try {
      const [detail, messages] = await Promise.all([
        serverApi<ConversationDetail>(`/conversations/${encodeURIComponent(wanted)}`),
        serverApi<MessagePage>(`/conversations/${encodeURIComponent(wanted)}/messages`),
      ]);
      selected = { detail, messages };
    } catch (error) {
      if (!(error instanceof ApiError) || (error.status !== 404 && error.status !== 400))
        throw error;
    }
  }
  const waiting = page.items.filter((c) => c.mode === 'human' && c.unreadCount > 0).length;

  return (
    <>
      <PageHeader
        title="Inbox"
        subtitle={`Все каналы в одной ленте${waiting ? ` · ${waiting} ждут ответа оператора` : ''}`}
      />
      <InboxClient
        initial={{ filter, page, selected }}
        myUserId={me.user.id}
        canManageChannels={me.user.role !== 'operator'}
      />
    </>
  );
}
