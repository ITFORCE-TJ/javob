'use client';

import { WS_EVENTS, type WsEventName } from '@javob/shared';
import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { type RealtimeConnectInfo } from './realtime-types';

export type RealtimeHandlers = Partial<Record<WsEventName, (data: never) => void>> & {
  /**
   * Called on every connect after the first page data: events sent between the server render (or
   * a disconnect) and this moment were missed, so reload what is on screen.
   */
  onConnect?: () => void;
};

async function getTicket(): Promise<RealtimeConnectInfo> {
  const res = await fetch('/api/realtime/ticket', { method: 'POST', cache: 'no-store' });
  if (!res.ok) throw new Error(`ticket ${res.status}`);
  return (await res.json()) as RealtimeConnectInfo;
}

/**
 * One Socket.IO connection to the API for the signed-in company. Every (re)connect fetches a new
 * single-use ticket through the web server, so the browser never holds an API token.
 */
export function useRealtime(handlers: RealtimeHandlers): { connected: boolean } {
  const [connected, setConnected] = useState(false);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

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
          handlersRef.current.onConnect?.();
        });
        socket.on('disconnect', () => setConnected(false));
        socket.on('connect_error', () => setConnected(false));
        for (const event of Object.values(WS_EVENTS)) {
          socket.on(event, (data: unknown) => {
            handlersRef.current[event]?.(data as never);
          });
        }
      })
      .catch(() => setConnected(false));

    return () => {
      cancelled = true;
      socket?.disconnect();
    };
  }, []);

  return { connected };
}
