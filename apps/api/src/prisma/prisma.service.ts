import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { ENV } from '../config/config.module';
import { type Env } from '../config/env';
import { PrismaClient } from '../generated/prisma/client';

/**
 * The one Prisma client of the process. Week 1 adds `withTenant(tenantId, fn)`, which sets
 * `app.tenant_id` inside a transaction so Row Level Security policies apply.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(ENV) env: Env) {
    super({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
