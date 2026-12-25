import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { ConfigModule } from './config/config.module';
import { CryptoModule } from './crypto/crypto.module';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { UsersModule } from './users/users.module';

/**
 * Root module of the HTTP process. Feature modules (auth, tenants, channels, webhooks,
 * conversations, ai, knowledge) are added here as the weeks land; see CLAUDE.md for the map.
 */
@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    RedisModule,
    CryptoModule,
    HealthModule,
    AuthModule,
    UsersModule,
  ],
})
export class AppModule {}
