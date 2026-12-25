import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { ENV } from '../config/config.module';
import { type Env } from '../config/env';
import { type Prisma, PrismaClient } from '../generated/prisma/client';
import { isUuid } from '../common/uuid7';

/** Transaction client scoped to one tenant by Row Level Security. */
export type TenantTx = Prisma.TransactionClient;

/**
 * The one Prisma client of the process. The app connects as `javob_app`, which is subject to the
 * Row Level Security policies, so tenant data is readable only inside `withTenant`.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(ENV) env: Env) {
    super({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) });
  }

  /**
   * Runs `fn` in a transaction where `app.tenant_id` is set, so every query sees and writes only
   * this tenant's rows. Still filter by tenant_id in queries: RLS is the safety net, not the filter.
   */
  async withTenant<T>(
    tenantId: string,
    fn: (tx: TenantTx) => Promise<T>,
    options?: { timeoutMs?: number },
  ): Promise<T> {
    if (!isUuid(tenantId)) throw new Error('withTenant: tenantId must be a UUID');
    return this.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
        return fn(tx);
      },
      { timeout: options?.timeoutMs ?? 10_000 },
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
