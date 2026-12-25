import { type Prisma } from '../generated/prisma/client';
import { type TenantTx } from '../prisma/prisma.service';

export interface AuditEntry {
  tenantId: string;
  userId: string | null;
  /** dot.separated verb, e.g. "user.created", "auth.password_changed" */
  action: string;
  entity: string;
  entityId?: string;
  /** Never put secrets, tokens or passwords here. */
  data?: Prisma.InputJsonValue;
}

/** Writes an audit_log row in the caller's tenant transaction (so it commits with the change). */
export async function writeAudit(tx: TenantTx, entry: AuditEntry): Promise<void> {
  await tx.auditLog.create({
    data: {
      tenantId: entry.tenantId,
      userId: entry.userId,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId ?? null,
      data: entry.data ?? {},
    },
  });
}
