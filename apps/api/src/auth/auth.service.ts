import { randomBytes } from 'node:crypto';
import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  type AuthSession,
  type AuthTenant,
  type AuthUser,
  type CompanyChoice,
  type MeResponse,
} from '@javob/shared';
import { writeAudit } from '../audit/audit';
import { uuidv7 } from '../common/uuid7';
import { Prisma } from '../generated/prisma/client';
import { PrismaService, type TenantTx } from '../prisma/prisma.service';
import { type AuthContext } from './auth-context';
import { type ChangePasswordInput, type LoginInput, type RegisterInput } from './auth.schemas';
import { unauthorized } from './jwt-auth.guard';
import { LoginRateLimiter } from './login-rate-limiter';
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from './password';
import { slugify, withSuffix } from './slug';
import { hashToken, TokensService } from './tokens.service';

export interface ClientInfo {
  ip: string;
  userAgent: string | null;
}

interface LoginCandidate {
  user_id: string;
  tenant_id: string;
  tenant_slug: string;
  tenant_name: string;
  tenant_status: 'active' | 'suspended' | 'deleted';
  password_hash: string;
}

/** A revoked refresh token used again after this grace period means it was stolen. */
const REUSE_GRACE_MS = 30_000;

const userSelect = { id: true, email: true, name: true, role: true } as const;
const tenantSelect = { id: true, name: true, slug: true } as const;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokensService,
    private readonly limiter: LoginRateLimiter,
  ) {}

  /** Creates a company, its owner and default AI settings, and signs the owner in. */
  async register(input: RegisterInput, client: ClientInfo): Promise<AuthSession> {
    await this.limiter.assertRegisterAllowed(client.ip);
    const passwordHash = await hashPassword(input.password);
    const baseSlug = input.slug ?? slugify(input.companyName);

    for (let attempt = 0; attempt < 4; attempt++) {
      const slug = attempt === 0 ? baseSlug : withSuffix(baseSlug, randomBytes(2).toString('hex'));
      const tenantId = uuidv7();
      try {
        return await this.prisma.withTenant(tenantId, async (tx) => {
          const tenant = await tx.tenant.create({
            data: { id: tenantId, name: input.companyName, slug },
            select: tenantSelect,
          });
          const user = await tx.user.create({
            data: {
              tenantId,
              email: input.email,
              passwordHash,
              name: input.name,
              role: 'owner',
            },
            select: userSelect,
          });
          await tx.aiSettings.create({ data: { tenantId } });
          await writeAudit(tx, {
            tenantId,
            userId: user.id,
            action: 'tenant.registered',
            entity: 'tenant',
            entityId: tenantId,
            data: { slug },
          });
          return (await this.issueSession(tx, user, tenant, client)).session;
        });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        if (input.slug) {
          throw new HttpException(
            {
              error: {
                code: 'CONFLICT',
                message: 'This company address is taken',
                details: { field: 'slug' },
              },
            },
            HttpStatus.CONFLICT,
          );
        }
      }
    }
    throw new HttpException(
      { error: { code: 'CONFLICT', message: 'Could not pick a free company address' } },
      HttpStatus.CONFLICT,
    );
  }

  async login(input: LoginInput, client: ClientInfo): Promise<AuthSession> {
    await this.limiter.assertLoginAllowed(client.ip, input.email);

    const candidates = await this.prisma.$queryRaw<LoginCandidate[]>`
      SELECT * FROM auth_login_candidates(${input.email})`;
    const inCompany = input.company
      ? candidates.filter((c) => c.tenant_slug === input.company)
      : candidates;

    const matches: LoginCandidate[] = [];
    for (const candidate of inCompany) {
      if (await verifyPassword(input.password, candidate.password_hash)) matches.push(candidate);
    }
    if (inCompany.length === 0) await verifyPassword(input.password, await DUMMY_PASSWORD_HASH);

    if (matches.length === 0) {
      await this.limiter.recordLoginFailure(client.ip, input.email);
      throw new HttpException(
        { error: { code: 'INVALID_CREDENTIALS', message: 'Wrong email or password' } },
        HttpStatus.UNAUTHORIZED,
      );
    }
    if (matches.length > 1) {
      const companies: CompanyChoice[] = matches.map((m) => ({
        slug: m.tenant_slug,
        name: m.tenant_name,
      }));
      throw new HttpException(
        {
          error: {
            code: 'COMPANY_REQUIRED',
            message: 'This email works in several companies; choose one',
            details: { companies },
          },
        },
        HttpStatus.CONFLICT,
      );
    }

    const match = matches[0]!;
    if (match.tenant_status !== 'active') {
      throw new HttpException(
        { error: { code: 'TENANT_SUSPENDED', message: 'Company account is not active' } },
        HttpStatus.FORBIDDEN,
      );
    }
    await this.limiter.clearLoginFailures(client.ip, input.email);

    return this.prisma.withTenant(match.tenant_id, async (tx) => {
      const user = await tx.user.findFirstOrThrow({
        where: { id: match.user_id, tenantId: match.tenant_id },
        select: userSelect,
      });
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: match.tenant_id },
        select: tenantSelect,
      });
      await tx.user.update({ where: { id: user.id }, data: { lastSeenAt: new Date() } });
      return (await this.issueSession(tx, user, tenant, client)).session;
    });
  }

  /** Rotates the refresh token: the old one is revoked, a new pair is returned. */
  async refresh(refreshToken: string, client: ClientInfo): Promise<AuthSession> {
    const claims = await this.tokens.verifyRefresh(refreshToken);
    if (!claims) throw unauthorized('Refresh token is invalid or expired');

    type RefreshOutcome = { session: AuthSession } | { error: 'invalid' | 'reused' };
    const result = await this.prisma.withTenant(
      claims.tenantId,
      async (tx): Promise<RefreshOutcome> => {
        const row = await tx.refreshToken.findFirst({
          where: { id: claims.tokenId, tenantId: claims.tenantId, userId: claims.userId },
        });
        if (!row || row.tokenHash !== hashToken(refreshToken)) return { error: 'invalid' };
        if (row.revokedAt) {
          // Logged out, password changed, or revoked after a reuse: never valid again.
          if (!row.replacedById) return { error: 'invalid' };
          if (Date.now() - row.revokedAt.getTime() > REUSE_GRACE_MS) {
            // A rotated token replayed later: someone has a copy. End every session of this user.
            await tx.refreshToken.updateMany({
              where: { userId: row.userId, tenantId: claims.tenantId, revokedAt: null },
              data: { revokedAt: new Date() },
            });
            await writeAudit(tx, {
              tenantId: claims.tenantId,
              userId: row.userId,
              action: 'auth.refresh_reuse_detected',
              entity: 'user',
              entityId: row.userId,
            });
            return { error: 'reused' };
          }
          // Within the leeway: issue another pair below; the old row stays as it is.
        }
        if (row.expiresAt.getTime() <= Date.now()) return { error: 'invalid' };

        const user = await tx.user.findFirst({
          where: { id: row.userId, tenantId: claims.tenantId },
          select: { ...userSelect, tenant: { select: { ...tenantSelect, status: true } } },
        });
        if (!user || user.tenant.status !== 'active') return { error: 'invalid' };

        const { tenant, ...plainUser } = user;
        const { status: _status, ...plainTenant } = tenant;
        const issued = await this.issueSession(tx, plainUser, plainTenant, client);
        if (!row.revokedAt) {
          await tx.refreshToken.update({
            where: { id: row.id },
            data: { revokedAt: new Date(), replacedById: issued.refreshTokenId },
          });
        }
        return { session: issued.session };
      },
    );

    if ('session' in result) return result.session;
    if (result.error === 'reused') {
      this.logger.warn(`Refresh token reuse for user ${claims.userId}; all sessions revoked`);
    }
    throw unauthorized('Refresh token is invalid or expired');
  }

  /** Revokes one refresh token. Always succeeds, so logout never fails on the client. */
  async logout(refreshToken: string): Promise<void> {
    const claims = await this.tokens.verifyRefresh(refreshToken);
    if (!claims) return;
    await this.prisma.withTenant(claims.tenantId, (tx) =>
      tx.refreshToken.updateMany({
        where: {
          id: claims.tokenId,
          tenantId: claims.tenantId,
          tokenHash: hashToken(refreshToken),
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      }),
    );
  }

  async me(auth: AuthContext): Promise<MeResponse> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const user = await tx.user.findFirstOrThrow({
        where: { id: auth.userId, tenantId: auth.tenantId },
        select: userSelect,
      });
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: auth.tenantId },
        select: tenantSelect,
      });
      return { user, tenant };
    });
  }

  /** Changes the caller's password and signs out every other session. */
  async changePassword(auth: AuthContext, input: ChangePasswordInput): Promise<void> {
    const newHash = await hashPassword(input.newPassword);
    await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const user = await tx.user.findFirstOrThrow({
        where: { id: auth.userId, tenantId: auth.tenantId },
        select: { passwordHash: true },
      });
      if (!(await verifyPassword(input.currentPassword, user.passwordHash))) {
        throw new HttpException(
          { error: { code: 'INVALID_CREDENTIALS', message: 'Current password is wrong' } },
          HttpStatus.BAD_REQUEST,
        );
      }
      await tx.user.update({ where: { id: auth.userId }, data: { passwordHash: newHash } });
      await tx.refreshToken.updateMany({
        where: { userId: auth.userId, tenantId: auth.tenantId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await writeAudit(tx, {
        tenantId: auth.tenantId,
        userId: auth.userId,
        action: 'auth.password_changed',
        entity: 'user',
        entityId: auth.userId,
      });
    });
  }

  private async issueSession(
    tx: TenantTx,
    user: AuthUser,
    tenant: AuthTenant,
    client: ClientInfo,
  ): Promise<{ session: AuthSession; refreshTokenId: string }> {
    const tokenId = uuidv7();
    const refreshExpiresAt = this.tokens.refreshExpiry();
    const refresh = await this.tokens.signRefresh(
      { userId: user.id, tenantId: tenant.id, tokenId },
      refreshExpiresAt,
    );
    await tx.refreshToken.create({
      data: {
        id: tokenId,
        tenantId: tenant.id,
        userId: user.id,
        tokenHash: hashToken(refresh.token),
        expiresAt: refreshExpiresAt,
        userAgent: client.userAgent?.slice(0, 300) ?? null,
      },
    });
    const access = await this.tokens.signAccess({
      userId: user.id,
      tenantId: tenant.id,
      role: user.role,
    });
    const session: AuthSession = {
      accessToken: access.token,
      accessTokenExpiresAt: access.expiresAt.toISOString(),
      refreshToken: refresh.token,
      refreshTokenExpiresAt: refresh.expiresAt.toISOString(),
      user,
      tenant,
    };
    return { session, refreshTokenId: tokenId };
  }
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
