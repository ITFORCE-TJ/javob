import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { type TeamMember, type UserRole } from '@javob/shared';
import { writeAudit } from '../audit/audit';
import { type AuthContext } from '../auth/auth-context';
import { hashPassword } from '../auth/password';
import { isUuid } from '../common/uuid7';
import { Prisma } from '../generated/prisma/client';
import { operatorMedianReplySec } from '../analytics/reply-times';
import { PrismaService, type TenantTx } from '../prisma/prisma.service';
import { assertPlanAllows } from '../team/plan-limits';
import { PresenceService } from '../team/presence.service';
import { assignableRoles, canManage } from './users.policy';
import { type CreateUserInput, type UpdateUserInput } from './users.schemas';

const memberSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  lastSeenAt: true,
  createdAt: true,
  isAvailable: true,
} as const;

type MemberRow = Prisma.UserGetPayload<{ select: typeof memberSelect }>;

interface MemberExtras {
  isOnline: boolean;
  openAssigned: number;
  medianReplySec: number | null;
}

function toMember(row: MemberRow, extras: MemberExtras): TeamMember {
  return {
    ...row,
    ...extras,
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

const DAY_MS = 86_400_000;

function forbidden(message: string): HttpException {
  return new HttpException({ error: { code: 'FORBIDDEN', message } }, HttpStatus.FORBIDDEN);
}

function notFound(): HttpException {
  return new HttpException(
    { error: { code: 'NOT_FOUND', message: 'User not found' } },
    HttpStatus.NOT_FOUND,
  );
}

/** Team management inside the caller's company. Every query runs under withTenant. */
@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly presence: PresenceService,
  ) {}

  /** The team with live presence, load (open assigned conversations) and median reply time. */
  async list(auth: AuthContext): Promise<TeamMember[]> {
    const { rows, open, medians } = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const rows = await tx.user.findMany({
        where: { tenantId: auth.tenantId },
        select: memberSelect,
        orderBy: { createdAt: 'asc' },
      });
      const counts = await tx.conversation.groupBy({
        by: ['assigneeId'],
        where: { tenantId: auth.tenantId, assigneeId: { not: null }, status: { not: 'closed' } },
        _count: { _all: true },
      });
      const medians = await operatorMedianReplySec(
        tx,
        auth.tenantId,
        new Date(Date.now() - 30 * DAY_MS),
      );
      return { rows, open: new Map(counts.map((c) => [c.assigneeId, c._count._all])), medians };
    });
    const online = await this.presence.onlineSet(rows.map((r) => r.id)).catch(() => new Set());
    return rows.map((row) => toMember(row, this.extras(row.id, online, open, medians)));
  }

  private extras(
    id: string,
    online: Set<unknown>,
    open: Map<string | null, number>,
    medians: Map<string, number>,
  ): MemberExtras {
    return {
      isOnline: online.has(id),
      openAssigned: open.get(id) ?? 0,
      medianReplySec: medians.get(id) ?? null,
    };
  }

  /** One member with live extras (after a change). */
  private async member(tx: TenantTx, tenantId: string, row: MemberRow): Promise<TeamMember> {
    const open = await tx.conversation.count({
      where: { tenantId, assigneeId: row.id, status: { not: 'closed' } },
    });
    const medians = await operatorMedianReplySec(tx, tenantId, new Date(Date.now() - 30 * DAY_MS));
    const online = await this.presence.onlineSet([row.id]).catch(() => new Set<string>());
    return toMember(row, this.extras(row.id, online, new Map([[row.id, open]]), medians));
  }

  async create(auth: AuthContext, input: CreateUserInput): Promise<TeamMember> {
    if (!assignableRoles(auth.role).includes(input.role)) {
      throw forbidden(`Your role cannot add a user with role ${input.role}`);
    }
    const passwordHash = await hashPassword(input.password);
    try {
      return await this.prisma.withTenant(auth.tenantId, async (tx) => {
        await assertPlanAllows(tx, auth.tenantId, 'users');
        const row = await tx.user.create({
          data: {
            tenantId: auth.tenantId,
            email: input.email,
            name: input.name,
            role: input.role,
            passwordHash,
          },
          select: memberSelect,
        });
        await writeAudit(tx, {
          tenantId: auth.tenantId,
          userId: auth.userId,
          action: 'user.created',
          entity: 'user',
          entityId: row.id,
          data: { role: input.role },
        });
        return toMember(row, { isOnline: false, openAssigned: 0, medianReplySec: null });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new HttpException(
          {
            error: {
              code: 'CONFLICT',
              message: 'A user with this email is already in the company',
              details: { field: 'email' },
            },
          },
          HttpStatus.CONFLICT,
        );
      }
      throw error;
    }
  }

  async update(auth: AuthContext, id: string, input: UpdateUserInput): Promise<TeamMember> {
    const passwordHash = input.password ? await hashPassword(input.password) : undefined;
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const target = await this.findTarget(tx, auth, id);
      const isSelf = target.id === auth.userId;
      // Everyone may rename themselves and pause their own assignment; the rest needs management rights.
      const onlyOwnProfile = isSelf && input.role === undefined && input.password === undefined;
      if (!onlyOwnProfile && !canManage(auth.role, target.role)) {
        throw forbidden('Your role cannot change this user');
      }
      if (input.password && isSelf) {
        throw forbidden('Use change-password to change your own password');
      }
      if (input.role && input.role !== target.role) {
        if (!assignableRoles(auth.role).includes(input.role)) {
          throw forbidden(`Your role cannot give role ${input.role}`);
        }
        if (target.role === 'owner') await this.assertAnotherOwner(tx, auth.tenantId, target.id);
      }

      const row = await tx.user.update({
        where: { id: target.id },
        data: { name: input.name, role: input.role, passwordHash, isAvailable: input.isAvailable },
        select: memberSelect,
      });
      if (passwordHash) {
        await tx.refreshToken.updateMany({
          where: { userId: target.id, tenantId: auth.tenantId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      await writeAudit(tx, {
        tenantId: auth.tenantId,
        userId: auth.userId,
        action: 'user.updated',
        entity: 'user',
        entityId: target.id,
        data: {
          ...(input.name !== undefined && { name: true }),
          ...(input.role !== undefined && { role: { from: target.role, to: input.role } }),
          ...(passwordHash && { passwordReset: true }),
          ...(input.isAvailable !== undefined && { isAvailable: input.isAvailable }),
        },
      });
      return this.member(tx, auth.tenantId, row);
    });
  }

  async remove(auth: AuthContext, id: string): Promise<void> {
    await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const target = await this.findTarget(tx, auth, id);
      if (target.id === auth.userId) throw forbidden('You cannot remove yourself');
      if (!canManage(auth.role, target.role)) throw forbidden('Your role cannot remove this user');
      if (target.role === 'owner') await this.assertAnotherOwner(tx, auth.tenantId, target.id);
      await tx.user.delete({ where: { id: target.id } });
      await writeAudit(tx, {
        tenantId: auth.tenantId,
        userId: auth.userId,
        action: 'user.removed',
        entity: 'user',
        entityId: target.id,
        data: { role: target.role },
      });
    });
  }

  private async findTarget(
    tx: TenantTx,
    auth: AuthContext,
    id: string,
  ): Promise<{ id: string; role: UserRole }> {
    if (!isUuid(id)) throw notFound();
    const target = await tx.user.findFirst({
      where: { id, tenantId: auth.tenantId },
      select: { id: true, role: true },
    });
    if (!target) throw notFound();
    return target;
  }

  private async assertAnotherOwner(
    tx: TenantTx,
    tenantId: string,
    exceptId: string,
  ): Promise<void> {
    const others = await tx.user.count({
      where: { tenantId, role: 'owner', id: { not: exceptId } },
    });
    if (others === 0) throw forbidden('The company must keep at least one owner');
  }
}
