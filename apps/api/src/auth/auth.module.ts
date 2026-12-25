import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ApiRateLimitGuard } from './api-rate-limit.guard';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { LoginRateLimiter } from './login-rate-limiter';
import { RolesGuard } from './roles.guard';
import { TokensService } from './tokens.service';

/** Registration, login, token refresh, and the global JwtAuthGuard + RolesGuard. */
@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    TokensService,
    LoginRateLimiter,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: ApiRateLimitGuard },
  ],
  exports: [TokensService],
})
export class AuthModule {}
