import { randomBytes } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { type RealtimeTicket } from '@javob/shared';
import { type Redis } from 'ioredis';
import { Server } from 'socket.io';
import { type AuthContext } from '../auth/auth-context';
import { ENV } from '../config/config.module';
import { type Env } from '../config/env';
import { REDIS } from '../redis/redis.module';
import { REALTIME_CHANNEL, type RealtimeEnvelope } from './realtime.publisher';

export const REALTIME_PATH = '/ws';
const TICKET_TTL_SEC = 60;
const ticketKey = (ticket: string) => `ws:ticket:${ticket}`;
export const tenantRoom = (tenantId: string) => `tenant:${tenantId}`;

/**
 * Socket.IO on the API's HTTP server at /ws. A browser gets a single-use ticket from
 * POST /api/v1/realtime/ticket (through the web app's server, so tokens stay in httpOnly cookies)
 * and joins its company's room. Events published by any process (RealtimePublisher, Redis pub/sub)
 * are forwarded to that room only.
 */
@Injectable()
export class RealtimeGateway implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeGateway.name);
  private io?: Server;
  private subscriber?: Redis;

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Pick<Env, 'CORS_ORIGINS'>,
  ) {}

  async issueTicket(auth: AuthContext): Promise<RealtimeTicket> {
    const ticket = randomBytes(24).toString('base64url');
    await this.redis.set(
      ticketKey(ticket),
      JSON.stringify({ userId: auth.userId, tenantId: auth.tenantId }),
      'EX',
      TICKET_TTL_SEC,
    );
    return {
      ticket,
      expiresAt: new Date(Date.now() + TICKET_TTL_SEC * 1000).toISOString(),
      path: REALTIME_PATH,
    };
  }

  async onApplicationBootstrap(): Promise<void> {
    const httpServer = this.adapterHost.httpAdapter?.getHttpServer();
    if (!httpServer) return;
    const io = new Server(httpServer, {
      path: REALTIME_PATH,
      cors: { origin: this.env.CORS_ORIGINS, credentials: true },
      serveClient: false,
    });
    io.use((socket, next) => {
      const ticket = (socket.handshake.auth as { ticket?: unknown } | undefined)?.ticket;
      if (typeof ticket !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(ticket)) {
        next(new Error('UNAUTHORIZED'));
        return;
      }
      this.redis
        .getdel(ticketKey(ticket))
        .then((raw) => {
          if (!raw) return next(new Error('UNAUTHORIZED'));
          const claims = JSON.parse(raw) as { userId: string; tenantId: string };
          socket.data.userId = claims.userId;
          socket.data.tenantId = claims.tenantId;
          next();
        })
        .catch(() => next(new Error('UNAVAILABLE')));
    });
    io.on('connection', (socket) => {
      void socket.join(tenantRoom(socket.data.tenantId as string));
    });
    this.io = io;

    this.subscriber = this.redis.duplicate();
    this.subscriber.on('message', (_channel: string, raw: string) => {
      try {
        const { tenantId, event, data } = JSON.parse(raw) as RealtimeEnvelope;
        if (typeof tenantId === 'string' && typeof event === 'string') {
          io.to(tenantRoom(tenantId)).emit(event, data);
        }
      } catch {
        this.logger.warn('Dropped a malformed realtime message');
      }
    });
    await this.subscriber.subscribe(REALTIME_CHANNEL);
  }

  async onModuleDestroy(): Promise<void> {
    await this.subscriber?.quit().catch(() => this.subscriber?.disconnect());
    await new Promise<void>((resolve) => {
      if (!this.io) return resolve();
      // Closing io would also close the HTTP server, which Nest closes itself.
      this.io.disconnectSockets(true);
      resolve();
    });
  }
}
