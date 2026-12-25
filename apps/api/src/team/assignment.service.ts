import { Injectable, Logger } from '@nestjs/common';
import { type ConversationAssignedEvent, WS_EVENTS } from '@javob/shared';
import { conversationInclude, toListItem } from '../conversations/conversation.mapper';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimePublisher } from '../realtime/realtime.publisher';
import { pickAssignee } from './assignment';
import { PresenceService } from './presence.service';

/**
 * Automatic assignment ("по кругу между операторами онлайн"). Called after a handoff, when a
 * customer writes in a conversation that waits for an operator, and every minute by maintenance
 * for conversations still in the queue (e.g. nobody was online). Manual companies keep the queue.
 */
@Injectable()
export class AssignmentService {
  private readonly logger = new Logger(AssignmentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly presence: PresenceService,
    private readonly realtime: RealtimePublisher,
  ) {}

  /** Gives the conversation to the next operator if the company assigns in turn. */
  async autoAssign(tenantId: string, conversationId: string): Promise<string | null> {
    const result = await this.prisma.withTenant(tenantId, async (tx) => {
      // One assignment at a time per company, so two handoffs never pick by the same counts.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${tenantId}, 7))`;
      const tenant = await tx.tenant.findFirst({
        where: { id: tenantId },
        select: { assignmentMode: true, maxOpenPerOperator: true },
      });
      if (tenant?.assignmentMode !== 'round_robin') return null;
      const waiting = await tx.conversation.findFirst({
        where: {
          id: conversationId,
          tenantId,
          mode: 'human',
          assigneeId: null,
          status: { not: 'closed' },
        },
        select: { id: true },
      });
      if (!waiting) return null;

      const users = await tx.user.findMany({
        where: { tenantId, isAvailable: true },
        select: { id: true, lastAssignedAt: true },
      });
      const online = await this.presence.onlineSet(users.map((u) => u.id));
      const people = users.filter((u) => online.has(u.id));
      if (people.length === 0) return null;
      const counts = await tx.conversation.groupBy({
        by: ['assigneeId'],
        where: { tenantId, assigneeId: { in: people.map((u) => u.id) }, status: { not: 'closed' } },
        _count: { _all: true },
      });
      const open = new Map(counts.map((c) => [c.assigneeId, c._count._all]));
      const pick = pickAssignee(
        people.map((u) => ({ ...u, openAssigned: open.get(u.id) ?? 0 })),
        tenant.maxOpenPerOperator,
      );
      if (!pick) return null;
      await tx.conversation.update({ where: { id: waiting.id }, data: { assigneeId: pick } });
      await tx.user.update({ where: { id: pick }, data: { lastAssignedAt: new Date() } });
      return tx.conversation.findFirstOrThrow({
        where: { id: waiting.id, tenantId },
        include: conversationInclude,
      });
    });
    if (!result) return null;
    const item = toListItem(result);
    const event: ConversationAssignedEvent = {
      conversationId: result.id,
      assigneeId: result.assigneeId,
      byUserId: null,
      contactName: item.contact.name ?? item.contact.profileName,
      channelType: item.channel.type,
    };
    await this.realtime.publish(tenantId, WS_EVENTS.conversationUpdated, item);
    await this.realtime.publish(tenantId, WS_EVENTS.conversationAssigned, event);
    return result.assigneeId;
  }

  /** Best effort wrapper for pipelines: an assignment failure never fails the job. */
  async tryAutoAssign(tenantId: string, conversationId: string): Promise<void> {
    await this.autoAssign(tenantId, conversationId).catch((error: unknown) =>
      this.logger.warn(`Auto-assign of ${conversationId} failed: ${String(error)}`),
    );
  }

  /** Maintenance: conversations still waiting in round-robin companies. Returns how many got someone. */
  async sweep(limit = 200): Promise<number> {
    const rows = await this.prisma.$queryRaw<
      { tenant_id: string; conversation_id: string }[]
    >`SELECT tenant_id, conversation_id FROM round_robin_queue(${limit}::integer)`;
    let assigned = 0;
    for (const row of rows) {
      if (await this.autoAssign(row.tenant_id, row.conversation_id).catch(() => null)) assigned++;
    }
    if (assigned) this.logger.log(`Round robin assigned ${assigned} waiting conversation(s)`);
    return assigned;
  }
}
