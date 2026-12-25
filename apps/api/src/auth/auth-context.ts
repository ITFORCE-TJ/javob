import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import { type UserRole } from '@javob/shared';
import type { Request } from 'express';

/** Who is calling. Set by JwtAuthGuard from a verified access token and a fresh DB read. */
export interface AuthContext {
  userId: string;
  tenantId: string;
  role: UserRole;
}

export type AuthedRequest = Request & { auth?: AuthContext };

export const IS_PUBLIC = 'javob:isPublic';
export const ROLES = 'javob:roles';

/** Route needs no access token (login, register, refresh, health, webhooks). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Route is limited to these roles (checked after authentication). */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES, roles);

/** `@Auth() auth: AuthContext` in a controller method. Tenant id comes only from here. */
export const Auth = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthContext => {
  const auth = ctx.switchToHttp().getRequest<AuthedRequest>().auth;
  if (!auth) throw new Error('@Auth() used on a route without JwtAuthGuard');
  return auth;
});
