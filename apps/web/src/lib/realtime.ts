'use client';

import { WS_EVENTS, type WsEventName } from '@javob/shared';
import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { io, type Socket } from 'socket.io-client';
import { type RealtimeConnectInfo } from './realtime-types';

export type RealtimeHandlers = Partial<Record<WsEventName, (data: never) => void>> & {
  /**
   * Called on every connect after the first page data: events sent between the server render (or
   * a disconnect) and this moment were missed, so reload what is on screen.
   */
  onConnect?: () => void;
};

type Subscriber = { current: RealtimeHandlers };

interface RealtimeContextValue {
  connected: boolean;
  subscribe: (subscriber: Subscriber) => () => void;
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

async function getTicket(): Promise<RealtimeConnectInfo> {
  const res = await fetch('/api/realtime/ticket', { method: 'POST', cache: 'no-store' });
  if (!res.ok) throw new Error(`ticket ${res.status}`);
  return (await res.json()) as RealtimeConnectInfo;
}

/**
 * The one Socket.IO connection to the API for the signed-in company, shared by every screen
 * through `useRealtime`. Every (re)connect fetches a new single-use ticket through the web server,
 * so the browser never holds an API token.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const [connected, setConnected] = useState(false);
  const subscribers = useRef(new Set<Subscriber>());

  useEffect(() => {
    let socket: Socket | undefined;
    let cancelled = false;

    void getTicket()
      .then((first) => {
        if (cancelled) return;
        let pending: string | null = first.ticket;
        socket = io(first.url, {
          path: first.path,
          transports: ['websocket'],
          auth: (cb) => {
            if (pending) {
              const ticket = pending;
              pending = null;
              cb({ ticket });
              return;
            }
            getTicket()
              .then((t) => cb({ ticket: t.ticket }))
              .catch(() => cb({ ticket: '' }));
          },
          reconnectionDelay: 1_000,
          reconnectionDelayMax: 10_000,
        });
        socket.on('connect', () => {
          setConnected(true);
          for (const s of [...subscribers.current]) s.current.onConnect?.();
        });
        socket.on('disconnect', () => setConnected(false));
        socket.on('connect_error', () => setConnected(false));
        for (const event of Object.values(WS_EVENTS)) {
          socket.on(event, (data: unknown) => {
            for (const s of [...subscribers.current]) s.current[event]?.(data as never);
          });
        }
      })
      .catch(() => setConnected(false));

    return () => {
      cancelled = true;
      socket?.disconnect();
    };
  }, []);

  const subscribe = useCallback((subscriber: Subscriber) => {
    subscribers.current.add(subscriber);
    return () => {
      subscribers.current.delete(subscriber);
    };
  }, []);

  const value = useMemo(() => ({ connected, subscribe }), [connected, subscribe]);
  return createElement(RealtimeContext.Provider, { value }, children);
}

/** Listens to WebSocket events on the shared connection while the component is mounted. */
export function useRealtime(handlers: RealtimeHandlers): { connected: boolean } {
  const context = useContext(RealtimeContext);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const subscribe = context?.subscribe;

  useEffect(() => subscribe?.(handlersRef), [subscribe]);

  return { connected: context?.connected ?? false };
}
