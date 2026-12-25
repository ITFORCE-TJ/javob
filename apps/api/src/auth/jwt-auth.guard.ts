import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../prisma/prisma.service';
import { type AuthedRequest, IS_PUBLIC } from './auth-context';
import { TokensService } from './tokens.service';

export function unauthorized(message = 'Authentication required'): HttpException {
  return new HttpException({ error: { code: 'UNAUTHORIZED', message } }, HttpStatus.UNAUTHORIZED);
}

/**
 * Global guard: every route needs `Authorization: Bearer <access token>` unless marked @Public().
 * The user is re-read from the database (inside its tenant) so a deleted user, a changed role or
 * a suspended company take effect immediately, not when the token expires.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokensService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const header = req.headers.authorization ?? '';
    const [scheme, token] = header.split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) throw unauthorized();

    const claims = await this.tokens.verifyAccess(token);
    if (!claims) throw unauthorized('Access token is invalid or expired');

    const user = await this.prisma.withTenant(claims.tenantId, (tx) =>
      tx.user.findFirst({
        where: { id: claims.userId, tenantId: claims.tenantId },
        select: { id: true, role: true, tenant: { select: { status: true } } },
      }),
    );
    if (!user) throw unauthorized('User no longer exists');
    if (user.tenant.status !== 'active') {
      throw new HttpException(
        { error: { code: 'TENANT_SUSPENDED', message: 'Company account is not active' } },
        HttpStatus.FORBIDDEN,
      );
    }
    req.auth = { userId: user.id, tenantId: claims.tenantId, role: user.role };
    return true;
  }
}
