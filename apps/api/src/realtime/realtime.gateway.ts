import { randomBytes } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { type PresenceEvent, type RealtimeTicket, WS_EVENTS } from '@javob/shared';
import { type Redis } from 'ioredis';
import { Server } from 'socket.io';
import { type AuthContext } from '../auth/auth-context';
import { ENV } from '../config/config.module';
import { type Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { PRESENCE_REFRESH_MS, PresenceService } from '../team/presence.service';
import { REALTIME_CHANNEL, type RealtimeEnvelope, RealtimePublisher } from './realtime.publisher';

export const REALTIME_PATH = '/ws';
const TICKET_TTL_SEC = 60;
const ticketKey = (ticket: string) => `ws:ticket:${ticket}`;
export const tenantRoom = (tenantId: string) => `tenant:${tenantId}`;
const userRoom = (userId: string) => `user:${userId}`;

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
  private presenceTimer?: NodeJS.Timeout;

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Pick<Env, 'CORS_ORIGINS'>,
    private readonly presence: PresenceService,
    private readonly publisher: RealtimePublisher,
    private readonly prisma: PrismaService,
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
      const userId = socket.data.userId as string;
      const tenantId = socket.data.tenantId as string;
      void socket.join([tenantRoom(tenantId), userRoom(userId)]);
      void this.markOnline(userId, tenantId);
      socket.on('disconnect', () => void this.markOfflineIfLast(io, userId, tenantId));
    });
    this.io = io;
    // Keep presence keys alive for everyone connected to this process (they expire otherwise).
    this.presenceTimer = setInterval(() => {
      for (const socket of io.sockets.sockets.values()) {
        void this.presence
          .touch(socket.data.userId as string, socket.data.tenantId as string)
          .catch(() => undefined);
      }
    }, PRESENCE_REFRESH_MS);
    this.presenceTimer.unref();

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

  private async markOnline(userId: string, tenantId: string): Promise<void> {
    try {
      if (await this.presence.touch(userId, tenantId)) await this.announce(userId, tenantId, true);
    } catch (error) {
      this.logger.warn(`Presence update failed: ${String(error)}`);
    }
  }

  private async markOfflineIfLast(io: Server, userId: string, tenantId: string): Promise<void> {
    try {
      // Other tabs of the same user on this process keep them online.
      if (io.sockets.adapter.rooms.get(userRoom(userId))?.size) return;
      await this.presence.clear(userId);
      await this.prisma.withTenant(tenantId, (tx) =>
        tx.user.updateMany({ where: { id: userId, tenantId }, data: { lastSeenAt: new Date() } }),
      );
      await this.announce(userId, tenantId, false);
    } catch (error) {
      this.logger.warn(`Presence update failed: ${String(error)}`);
    }
  }

  private async announce(userId: string, tenantId: string, isOnline: boolean): Promise<void> {
    const event: PresenceEvent = { userId, isOnline };
    await this.publisher.publish(tenantId, WS_EVENTS.presence, event);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.presenceTimer) clearInterval(this.presenceTimer);
    await this.subscriber?.quit().catch(() => this.subscriber?.disconnect());
    await new Promise<void>((resolve) => {
      if (!this.io) return resolve();
      // Closing io would also close the HTTP server, which Nest closes itself.
      this.io.disconnectSockets(true);
      resolve();
    });
  }
}
