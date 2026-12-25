import { HttpStatus, Injectable } from '@nestjs/common';
import { type TemplateItem } from '@javob/shared';
import { type AuthContext } from '../auth/auth-context';
import { writeAudit } from '../audit/audit';
import { apiError, notFound } from '../common/errors';
import { isUuid } from '../common/uuid7';
import { type Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { type CreateTemplateInput, type UpdateTemplateInput } from './templates.schemas';

type TemplateRow = Prisma.TemplateGetPayload<object>;

export function toTemplateItem(t: TemplateRow): TemplateItem {
  return {
    id: t.id,
    title: t.title,
    triggerKeywords: t.triggerKeywords,
    bodyRu: t.bodyRu,
    bodyTg: t.bodyTg,
    priority: t.priority,
    isActive: t.isActive,
    updatedAt: t.updatedAt.toISOString(),
  };
}

/** Quick-reply templates: sent as written (no LLM) when a trigger keyword matches. */
@Injectable()
export class TemplatesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(auth: AuthContext): Promise<TemplateItem[]> {
    const rows = await this.prisma.withTenant(auth.tenantId, (tx) =>
      tx.template.findMany({
        where: { tenantId: auth.tenantId },
        orderBy: [{ priority: 'desc' }, { title: 'asc' }],
        take: 500,
      }),
    );
    return rows.map(toTemplateItem);
  }

  async create(auth: AuthContext, input: CreateTemplateInput): Promise<TemplateItem> {
    const row = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const count = await tx.template.count({ where: { tenantId: auth.tenantId } });
      if (count >= 500) {
        throw apiError(HttpStatus.CONFLICT, 'PLAN_LIMIT', 'At most 500 templates per company');
      }
      const created = await tx.template.create({ data: { tenantId: auth.tenantId, ...input } });
      await writeAudit(tx, {
        tenantId: auth.tenantId,
        userId: auth.userId,
        action: 'template.create',
        entity: 'template',
        entityId: created.id,
        data: { title: created.title },
      });
      return created;
    });
    return toTemplateItem(row);
  }

  async update(auth: AuthContext, id: string, input: UpdateTemplateInput): Promise<TemplateItem> {
    const row = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const current = await this.find(tx, auth.tenantId, id);
      const next = { bodyRu: current.bodyRu, bodyTg: current.bodyTg, ...input };
      if (!next.bodyRu && !next.bodyTg) {
        throw apiError(
          HttpStatus.BAD_REQUEST,
          'VALIDATION_FAILED',
          'Write the text in Russian or Tajik',
        );
      }
      const updated = await tx.template.update({ where: { id: current.id }, data: input });
      await writeAudit(tx, {
        tenantId: auth.tenantId,
        userId: auth.userId,
        action: 'template.update',
        entity: 'template',
        entityId: current.id,
        data: { fields: Object.keys(input) },
      });
      return updated;
    });
    return toTemplateItem(row);
  }

  async remove(auth: AuthContext, id: string): Promise<void> {
    await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const current = await this.find(tx, auth.tenantId, id);
      await tx.template.delete({ where: { id: current.id } });
      await writeAudit(tx, {
        tenantId: auth.tenantId,
        userId: auth.userId,
        action: 'template.delete',
        entity: 'template',
        entityId: current.id,
        data: { title: current.title },
      });
    });
  }

  private async find(tx: Prisma.TransactionClient, tenantId: string, id: string) {
    if (!isUuid(id)) throw notFound('Template not found');
    const row = await tx.template.findFirst({ where: { id, tenantId } });
    if (!row) throw notFound('Template not found');
    return row;
  }
}
