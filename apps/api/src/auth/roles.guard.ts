import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { type UserRole } from '@javob/shared';
import { type AuthedRequest, ROLES } from './auth-context';

/** Global guard after JwtAuthGuard: enforces @Roles(...) when a route declares it. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles || roles.length === 0) return true;
    const auth = context.switchToHttp().getRequest<AuthedRequest>().auth;
    if (auth && roles.includes(auth.role)) return true;
    throw new HttpException(
      { error: { code: 'FORBIDDEN', message: 'Your role cannot do this' } },
      HttpStatus.FORBIDDEN,
    );
  }
}
