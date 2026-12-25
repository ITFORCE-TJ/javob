import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { type PlanUsage, type TeamSettings } from '@javob/shared';
import { writeAudit } from '../audit/audit';
import { type AuthContext } from '../auth/auth-context';
import { ChannelsService } from '../channels/channels.service';
import { apiError } from '../common/errors';
import { PrismaService } from '../prisma/prisma.service';
import { AssignmentService } from '../team/assignment.service';
import { planUsage } from '../team/plan-limits';
import { type DeleteCompanyInput, type UpdateTeamSettingsInput } from './company.schemas';

/** The caller's company: plan usage and how conversations are distributed. */
@Injectable()
export class CompanyService {
  private readonly logger = new Logger(CompanyService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly assignment: AssignmentService,
    private readonly channels: ChannelsService,
  ) {}

  /**
   * Deletes the whole company on the owner's request (security checklist: data deletion): first
   * releases every channel on Telegram / Meta so no more webhooks arrive, then deletes the tenant,
   * which cascades to users, channels, contacts, conversations, messages and the knowledge base.
   */
  async remove(auth: AuthContext, input: DeleteCompanyInput): Promise<void> {
    const tenant = await this.prisma.withTenant(auth.tenantId, (tx) =>
      tx.tenant.findFirstOrThrow({ where: { id: auth.tenantId }, select: { slug: true } }),
    );
    if (input.confirmSlug !== tenant.slug) {
      throw apiError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'VALIDATION_FAILED',
        'Type the company address exactly to confirm',
        { field: 'confirmSlug' },
      );
    }
    const channels = await this.prisma.withTenant(auth.tenantId, (tx) =>
      tx.channel.findMany({
        where: { tenantId: auth.tenantId, status: { not: 'disconnected' } },
        select: { id: true },
      }),
    );
    for (const channel of channels) {
      await this.channels
        .disconnect(auth, channel.id)
        .catch((error: unknown) =>
          this.logger.warn(`Could not release channel ${channel.id}: ${String(error)}`),
        );
    }
    await this.prisma.withTenant(
      auth.tenantId,
      (tx) => tx.tenant.deleteMany({ where: { id: auth.tenantId } }),
      { timeoutMs: 120_000 },
    );
    // The audit log is deleted with the company; keep one line in the server log.
    this.logger.log(`Company ${auth.tenantId} deleted by its owner ${auth.userId}`);
  }

  usage(auth: AuthContext): Promise<PlanUsage> {
    return this.prisma.withTenant(auth.tenantId, (tx) => planUsage(tx, auth.tenantId));
  }

  teamSettings(auth: AuthContext): Promise<TeamSettings> {
    return this.prisma.withTenant(auth.tenantId, (tx) =>
      tx.tenant.findFirstOrThrow({
        where: { id: auth.tenantId },
        select: { assignmentMode: true, maxOpenPerOperator: true },
      }),
    );
  }

  async updateTeamSettings(
    auth: AuthContext,
    input: UpdateTeamSettingsInput,
  ): Promise<TeamSettings> {
    const settings = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const row = await tx.tenant.update({
        where: { id: auth.tenantId },
        data: input,
        select: { assignmentMode: true, maxOpenPerOperator: true },
      });
      await writeAudit(tx, {
        tenantId: auth.tenantId,
        userId: auth.userId,
        action: 'team_settings.update',
        entity: 'tenant',
        entityId: auth.tenantId,
        data: input,
      });
      return row;
    });
    // Turning round robin on: hand out the waiting queue right away instead of in a minute.
    if (input.assignmentMode === 'round_robin') {
      const waiting = await this.prisma.withTenant(auth.tenantId, (tx) =>
        tx.conversation.findMany({
          where: {
            tenantId: auth.tenantId,
            mode: 'human',
            assigneeId: null,
            status: { not: 'closed' },
          },
          select: { id: true },
          orderBy: { lastMessageAt: { sort: 'asc', nulls: 'last' } },
          take: 200,
        }),
      );
      for (const c of waiting) await this.assignment.tryAutoAssign(auth.tenantId, c.id);
    }
    return settings;
  }
}
