import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type UserRole } from '@javob/shared';
import { jwtVerify, SignJWT } from 'jose';
import { ENV } from '../config/config.module';
import { type Env } from '../config/env';

const ISSUER = 'javob-api';

export interface AccessClaims {
  userId: string;
  tenantId: string;
  role: UserRole;
}

export interface RefreshClaims {
  userId: string;
  tenantId: string;
  tokenId: string;
}

export interface SignedToken {
  token: string;
  expiresAt: Date;
}

/**
 * Access tokens (15 min) and refresh tokens (30 days) are HS256 JWTs with different secrets and
 * audiences. A refresh token's `jti` is the refresh_tokens row id, so refresh finds its tenant and
 * row without a cross-tenant lookup.
 */
@Injectable()
export class TokensService {
  private readonly accessKey: Uint8Array;
  private readonly refreshKey: Uint8Array;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.accessKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
    this.refreshKey = new TextEncoder().encode(env.JWT_REFRESH_SECRET);
  }

  refreshExpiry(now = new Date()): Date {
    return new Date(now.getTime() + this.env.JWT_REFRESH_TTL * 1000);
  }

  async signAccess(claims: AccessClaims, now = new Date()): Promise<SignedToken> {
    const expiresAt = new Date(now.getTime() + this.env.JWT_ACCESS_TTL * 1000);
    const token = await new SignJWT({ tid: claims.tenantId, role: claims.role })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(claims.userId)
      .setIssuer(ISSUER)
      .setAudience('access')
      .setIssuedAt(Math.floor(now.getTime() / 1000))
      .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
      .sign(this.accessKey);
    return { token, expiresAt };
  }

  async signRefresh(
    claims: RefreshClaims,
    expiresAt: Date,
    now = new Date(),
  ): Promise<SignedToken> {
    const token = await new SignJWT({ tid: claims.tenantId })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(claims.userId)
      .setJti(claims.tokenId)
      .setIssuer(ISSUER)
      .setAudience('refresh')
      .setIssuedAt(Math.floor(now.getTime() / 1000))
      .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
      .sign(this.refreshKey);
    return { token, expiresAt };
  }

  /** Returns null for anything invalid: bad signature, expired, wrong audience, missing claims. */
  async verifyAccess(token: string): Promise<AccessClaims | null> {
    try {
      const { payload } = await jwtVerify(token, this.accessKey, {
        issuer: ISSUER,
        audience: 'access',
        algorithms: ['HS256'],
      });
      const { sub, tid, role } = payload;
      if (typeof sub !== 'string' || typeof tid !== 'string' || typeof role !== 'string') {
        return null;
      }
      return { userId: sub, tenantId: tid, role: role as UserRole };
    } catch {
      return null;
    }
  }

  async verifyRefresh(token: string): Promise<RefreshClaims | null> {
    try {
      const { payload } = await jwtVerify(token, this.refreshKey, {
        issuer: ISSUER,
        audience: 'refresh',
        algorithms: ['HS256'],
      });
      const { sub, tid, jti } = payload;
      if (typeof sub !== 'string' || typeof tid !== 'string' || typeof jti !== 'string') {
        return null;
      }
      return { userId: sub, tenantId: tid, tokenId: jti };
    } catch {
      return null;
    }
  }
}

/** Only this hash of a refresh token is stored. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
