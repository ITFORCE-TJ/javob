'use client';

import {
  type ConversationAssignedEvent,
  type ConversationListItem,
  type HandoffCreatedEvent,
} from '@javob/shared';
import { useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/toast';
import { Button } from '@/components/ui/button';
import { useRealtime } from '@/lib/realtime';

const HANDOFF_SETTLE_MS = 1_500;

function browserNotify(title: string, conversationId: string) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  // The toast already shows on a visible tab; the system notification is for a tab in the background.
  if (document.visibilityState === 'visible') return;
  try {
    const n = new Notification(title, { tag: `conversation-${conversationId}` });
    n.onclick = () => {
      window.focus();
      window.location.assign(`/inbox?c=${encodeURIComponent(conversationId)}`);
    };
  } catch {
    // Some mobile browsers allow notifications only from a service worker: the toast is enough.
  }
}

/**
 * App-wide notifications from the WebSocket: a conversation assigned to me, and the AI passing a
 * conversation to the shared queue.
 */
export function Notifier({ myUserId }: { myUserId: string }) {
  const toast = useToast();
  // Last known assignee per conversation, from list updates and assignment events.
  const assignees = useRef(new Map<string, string | null>());

  useRealtime({
    'conversation.updated': ((item: ConversationListItem) => {
      assignees.current.set(item.id, item.assigneeId);
    }) as (data: never) => void,
    'conversation.assigned': ((event: ConversationAssignedEvent) => {
      assignees.current.set(event.conversationId, event.assigneeId);
      if (event.assigneeId !== myUserId || event.byUserId === myUserId) return;
      const text = `Вам назначен диалог: ${event.contactName ?? 'клиент'}`;
      toast({
        text,
        href: `/inbox?c=${encodeURIComponent(event.conversationId)}`,
        tone: 'operator',
      });
      browserNotify(text, event.conversationId);
    }) as (data: never) => void,
    'handoff.created': ((event: HandoffCreatedEvent) => {
      // Round robin may assign the conversation right after the handoff: wait a moment.
      window.setTimeout(() => {
        if (assignees.current.get(event.conversationId)) return;
        const text = 'AI передал диалог в очередь';
        toast({
          text,
          href: `/inbox?filter=queue&c=${encodeURIComponent(event.conversationId)}`,
          tone: 'operator',
        });
        browserNotify(text, event.conversationId);
      }, HANDOFF_SETTLE_MS);
    }) as (data: never) => void,
  });

  return null;
}

/** Asks the browser for permission to show system notifications; hidden once decided. */
export function NotificationsButton() {
  const [state, setState] = useState<NotificationPermission | 'unsupported' | null>(null);

  useEffect(() => {
    setState(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  }, []);

  if (state === null || state === 'unsupported' || state === 'granted') return null;
  if (state === 'denied') {
    return (
      <span className="text-[12px] text-muted">Уведомления запрещены в настройках браузера</span>
    );
  }
  return (
    <Button
      variant="default"
      onClick={() => {
        void Notification.requestPermission().then(setState);
      }}
    >
      Включить уведомления
    </Button>
  );
}
