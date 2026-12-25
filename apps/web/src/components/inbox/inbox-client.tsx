'use client';

import {
  type ConversationDetail,
  type ConversationFilter,
  type ConversationListItem,
  type ConversationMode,
  type ConversationPage,
  type HandoffCreatedEvent,
  type MessageItem,
  type MessagePage,
} from '@javob/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchConversation,
  fetchConversations,
  fetchOlderMessages,
  markConversationRead,
  rejectDraft,
  sendDraft,
  sendReply,
  updateConversation,
  sendTemplate,
} from '@/app/(app)/inbox/actions';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/cn';
import { matchesFilter, sortConversations } from '@/lib/inbox-format';
import { useRealtime } from '@/lib/realtime';
import { ChatPanel } from './chat-panel';
import { ContactPanel } from './contact-panel';
import { ConversationList } from './conversation-list';

export interface InboxInitial {
  filter: ConversationFilter;
  page: ConversationPage;
  selected: { detail: ConversationDetail; messages: MessagePage } | null;
}

function upsertMessage(list: MessageItem[], message: MessageItem): MessageItem[] {
  const index = list.findIndex((m) => m.id === message.id);
  if (index === -1) {
    return [...list, message].sort((a, b) =>
      a.createdAt === b.createdAt
        ? a.id.localeCompare(b.id)
        : a.createdAt.localeCompare(b.createdAt),
    );
  }
  // The send response and the worker's status event race: never go back from sent/failed to pending.
  const current = list[index]!;
  if (current.deliveryStatus !== 'pending' && message.deliveryStatus === 'pending') return list;
  const next = [...list];
  next[index] = message;
  return next;
}

/** Three-column inbox from the prototype: list, chat, client card. Live through the WebSocket. */
export function InboxClient({
  initial,
  myUserId,
  canManageChannels = false,
}: {
  initial: InboxInitial;
  myUserId: string;
  canManageChannels?: boolean;
}) {
  const [filter, setFilter] = useState(initial.filter);
  const [items, setItems] = useState(initial.page.items);
  const [nextCursor, setNextCursor] = useState(initial.page.nextCursor);
  const [listLoading, setListLoading] = useState(false);
  const [detail, setDetail] = useState(initial.selected?.detail ?? null);
  const [messages, setMessages] = useState(initial.selected?.messages.items ?? []);
  const [prevCursor, setPrevCursor] = useState(initial.selected?.messages.prevCursor ?? null);
  const [chatLoading, setChatLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const selectedRef = useRef<string | null>(detail?.id ?? null);
  const filterRef = useRef(filter);
  filterRef.current = filter;

  const syncUrl = useCallback((nextFilter: ConversationFilter, id: string | null) => {
    const params = new URLSearchParams();
    if (nextFilter !== 'all') params.set('filter', nextFilter);
    if (id) params.set('c', id);
    const query = params.toString();
    window.history.replaceState(null, '', query ? `/inbox?${query}` : '/inbox');
  }, []);

  const reloadList = useCallback(async (nextFilter: ConversationFilter) => {
    setListLoading(true);
    const result = await fetchConversations(nextFilter);
    setListLoading(false);
    if (!result.ok) return setNotice('Не удалось загрузить диалоги');
    setItems(result.data.items);
    setNextCursor(result.data.nextCursor);
  }, []);

  const markRead = useCallback(async (id: string) => {
    const result = await markConversationRead(id);
    if (result.ok) setItems((list) => list.map((c) => (c.id === id ? result.data : c)));
  }, []);

  const open = useCallback(
    async (id: string) => {
      selectedRef.current = id;
      syncUrl(filterRef.current, id);
      setChatLoading(true);
      const result = await fetchConversation(id);
      if (selectedRef.current !== id) return;
      setChatLoading(false);
      if (!result.ok) return setNotice('Не удалось открыть диалог');
      setDetail(result.data.detail);
      setMessages(result.data.messages.items);
      setPrevCursor(result.data.messages.prevCursor);
      if (result.data.detail.unreadCount > 0) void markRead(id);
    },
    [markRead, syncUrl],
  );

  useEffect(() => {
    if (initial.selected && initial.selected.detail.unreadCount > 0) {
      void markRead(initial.selected.detail.id);
    }
  }, [initial.selected, markRead]);

  const onConversationUpdated = useCallback(
    (item: ConversationListItem) => {
      setItems((list) => {
        const rest = list.filter((c) => c.id !== item.id);
        return matchesFilter(item, filterRef.current, myUserId)
          ? sortConversations([item, ...rest])
          : rest;
      });
      if (item.id === selectedRef.current) {
        // Back with the AI means the handoff was resolved.
        setDetail((d) =>
          d ? { ...d, ...item, handoff: item.mode === 'human' ? d.handoff : null } : d,
        );
      }
    },
    [myUserId],
  );

  const onMessage = useCallback(
    (message: MessageItem) => {
      if (message.conversationId !== selectedRef.current) return;
      setMessages((list) => upsertMessage(list, message));
      if (message.direction === 'in') {
        // A new customer message also restarts the 24-hour reply window.
        setDetail((d) =>
          d
            ? {
                ...d,
                canReply: true,
                needsTemplate: false,
                humanAgentWindow: false,
                lastCustomerMsgAt: message.createdAt,
              }
            : d,
        );
        if (document.visibilityState === 'visible') void markRead(message.conversationId);
      }
    },
    [markRead],
  );

  const onDraft = useCallback((message: MessageItem) => {
    if (message.conversationId !== selectedRef.current) return;
    // One draft at a time: a new one replaces the old.
    setMessages((list) =>
      upsertMessage(
        list.filter((m) => !m.isDraft || m.id === message.id),
        message,
      ),
    );
  }, []);

  const onDraftRemoved = useCallback((event: { conversationId: string; messageId: string }) => {
    if (event.conversationId !== selectedRef.current) return;
    setMessages((list) => list.filter((m) => !(m.isDraft && m.id === event.messageId)));
  }, []);

  const onHandoff = useCallback((event: HandoffCreatedEvent) => {
    if (event.conversationId !== selectedRef.current) return;
    const { conversationId: _c, ...handoff } = event;
    setDetail((d) => (d ? { ...d, mode: 'human', handoff } : d));
  }, []);

  const { connected } = useRealtime({
    'conversation.updated': onConversationUpdated as (data: never) => void,
    'message.created': onMessage as (data: never) => void,
    'message.status': onMessage as (data: never) => void,
    'ai.draft': onDraft as (data: never) => void,
    'ai.draft.removed': onDraftRemoved as (data: never) => void,
    'handoff.created': onHandoff as (data: never) => void,
    onConnect: () => {
      void reloadList(filterRef.current);
      if (selectedRef.current) void open(selectedRef.current);
    },
  });

  async function changeFilter(next: ConversationFilter) {
    setFilter(next);
    filterRef.current = next;
    syncUrl(next, selectedRef.current);
    await reloadList(next);
  }

  async function loadMore() {
    if (!nextCursor) return;
    setListLoading(true);
    const result = await fetchConversations(filter, 'open', nextCursor);
    setListLoading(false);
    if (!result.ok) return;
    setItems((list) => [
      ...list,
      ...result.data.items.filter((c) => !list.some((x) => x.id === c.id)),
    ]);
    setNextCursor(result.data.nextCursor);
  }

  async function loadOlder() {
    if (!detail || !prevCursor) return;
    const result = await fetchOlderMessages(detail.id, prevCursor);
    if (!result.ok) return;
    setMessages((list) => [...result.data.items, ...list]);
    setPrevCursor(result.data.prevCursor);
  }

  async function send(text: string): Promise<string | null> {
    if (!detail) return null;
    const result = await sendReply(detail.id, text);
    if (!result.ok) {
      if (result.error.code === 'WINDOW_CLOSED')
        return 'Прошло больше 24 часов: канал не позволяет ответить';
      if (result.error.code === 'TEMPLATE_REQUIRED')
        return 'Прошло больше 24 часов: в WhatsApp можно отправить только шаблон';
      if (result.error.code === 'CHANNEL_DISCONNECTED')
        return 'Канал отключён: подключите его снова';
      return 'Не удалось отправить. Попробуйте ещё раз.';
    }
    setMessages((list) => upsertMessage(list, result.data));
    return null;
  }

  async function sendTemplateNow(templateId: string, params: string[]): Promise<string | null> {
    if (!detail) return null;
    const result = await sendTemplate(detail.id, templateId, params);
    if (!result.ok) {
      if (result.error.code === 'VALIDATION_FAILED') return 'Заполните все параметры шаблона';
      if (result.error.code === 'CONFLICT') return 'Meta ещё не одобрила этот шаблон';
      return sendErrorMessage(result.error.code);
    }
    setMessages((list) => upsertMessage(list, result.data));
    return null;
  }

  function sendErrorMessage(code: string): string {
    if (code === 'WINDOW_CLOSED') return 'Прошло больше 24 часов: канал не позволяет ответить';
    if (code === 'CHANNEL_DISCONNECTED') return 'Канал отключён: подключите его снова';
    if (code === 'NOT_FOUND') return 'Черновик уже отправлен или удалён';
    return 'Не удалось отправить. Попробуйте ещё раз.';
  }

  async function sendDraftNow(text?: string): Promise<string | null> {
    if (!detail) return null;
    const result = await sendDraft(detail.id, text);
    if (!result.ok) return sendErrorMessage(result.error.code);
    setMessages((list) => upsertMessage(list, result.data));
    return null;
  }

  async function rejectDraftNow(): Promise<string | null> {
    if (!detail) return null;
    const result = await rejectDraft(detail.id);
    if (!result.ok && result.error.code !== 'NOT_FOUND') return 'Не удалось отклонить черновик';
    setMessages((list) => list.filter((m) => !m.isDraft));
    return null;
  }

  async function patch(change: Parameters<typeof updateConversation>[1]) {
    if (!detail) return;
    const result = await updateConversation(detail.id, change);
    if (!result.ok) {
      setNotice(
        result.error.code === 'CONFLICT' ? result.error.message : 'Не удалось изменить диалог',
      );
      return;
    }
    setDetail(result.data);
    onConversationUpdated(result.data);
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 text-[12px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={cn('size-2 rounded-full', connected ? 'bg-ai' : 'bg-op')}
          />
          {connected ? 'Новые сообщения приходят сразу' : 'Переподключаемся…'}
        </span>
        {notice && (
          <button type="button" className="cursor-pointer text-bad" onClick={() => setNotice(null)}>
            {notice} ✕
          </button>
        )}
      </div>
      <Card className="grid h-[calc(100vh-190px)] min-h-[560px] grid-cols-1 overflow-hidden lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)_300px]">
        <div className={cn('min-h-0', detail ? 'hidden lg:flex lg:flex-col' : 'flex flex-col')}>
          <ConversationList
            items={items}
            filter={filter}
            selectedId={detail?.id ?? null}
            loading={listLoading}
            hasMore={Boolean(nextCursor)}
            onFilter={(f) => void changeFilter(f)}
            onSelect={(id) => void open(id)}
            onMore={() => void loadMore()}
          />
        </div>
        <div className={cn('min-h-0', detail ? 'flex flex-col' : 'hidden lg:flex lg:flex-col')}>
          <ChatPanel
            detail={detail}
            messages={messages}
            hasOlder={Boolean(prevCursor)}
            loading={chatLoading}
            onBack={() => {
              selectedRef.current = null;
              setDetail(null);
              syncUrl(filter, null);
            }}
            onSend={send}
            onSendDraft={sendDraftNow}
            onRejectDraft={rejectDraftNow}
            onSendTemplate={sendTemplateNow}
            canManageChannels={canManageChannels}
            onMode={(mode: ConversationMode) => void patch({ mode })}
            onClose={() => void patch({ status: 'closed' })}
            onOlder={() => void loadOlder()}
          />
        </div>
        <ContactPanel
          detail={detail}
          myUserId={myUserId}
          onAssign={(assignee) => void patch({ assignee })}
        />
      </Card>
    </div>
  );
}
