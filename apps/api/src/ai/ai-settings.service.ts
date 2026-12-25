import { Injectable } from '@nestjs/common';
import { type AiRunItem, type AiSettingsItem } from '@javob/shared';
import { type AuthContext } from '../auth/auth-context';
import { writeAudit } from '../audit/audit';
import { type Prisma } from '../generated/prisma/client';
import { PrismaService, type TenantTx } from '../prisma/prisma.service';
import { AiProviders } from './ai-providers.module';
import { type ListRunsQuery, type UpdateAiSettingsInput } from './ai-settings.schemas';
import { parseWorkingHours } from './working-hours';

export type AiSettingsRow = Prisma.AiSettingsGetPayload<object>;

/** The company's AI settings row, created with defaults on first use. */
export async function loadAiSettings(tx: TenantTx, tenantId: string): Promise<AiSettingsRow> {
  const existing = await tx.aiSettings.findUnique({ where: { tenantId } });
  if (existing) return existing;
  return tx.aiSettings.upsert({ where: { tenantId }, create: { tenantId }, update: {} });
}

@Injectable()
export class AiSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiProviders,
  ) {}

  async get(auth: AuthContext): Promise<AiSettingsItem> {
    const row = await this.prisma.withTenant(auth.tenantId, (tx) =>
      loadAiSettings(tx, auth.tenantId),
    );
    return this.toItem(row);
  }

  async update(auth: AuthContext, input: UpdateAiSettingsInput): Promise<AiSettingsItem> {
    const row = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      await loadAiSettings(tx, auth.tenantId);
      const { workingHours, ...rest } = input;
      const updated = await tx.aiSettings.update({
        where: { tenantId: auth.tenantId },
        data: { ...rest, ...(workingHours ? { workingHours } : {}) },
      });
      await writeAudit(tx, {
        tenantId: auth.tenantId,
        userId: auth.userId,
        action: 'ai_settings.update',
        entity: 'ai_settings',
        entityId: auth.tenantId,
        data: { fields: Object.keys(input) },
      });
      return updated;
    });
    return this.toItem(row);
  }

  async runs(auth: AuthContext, q: ListRunsQuery): Promise<AiRunItem[]> {
    const rows = await this.prisma.withTenant(auth.tenantId, (tx) =>
      tx.aiRun.findMany({
        where: {
          tenantId: auth.tenantId,
          ...(q.conversationId ? { conversationId: q.conversationId } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: q.limit,
      }),
    );
    return rows.map((r) => ({
      id: r.id,
      conversationId: r.conversationId,
      model: r.model,
      decision: r.decision,
      source: r.source,
      confidence: r.confidence,
      handoffReason: r.handoffReason,
      reason: r.reason,
      tokensIn: r.tokensIn,
      tokensOut: r.tokensOut,
      costUsd: r.costUsd.toString(),
      latencyMs: r.latencyMs,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  private toItem(row: AiSettingsRow): AiSettingsItem {
    return {
      personaPrompt: row.personaPrompt,
      model: row.model,
      defaultModel: this.ai.defaultModel,
      confidenceThreshold: row.confidenceThreshold,
      handoffKeywords: row.handoffKeywords,
      workingHours: parseWorkingHours(row.workingHours),
      replyDelaySec: row.replyDelaySec,
      defaultMode: row.defaultMode,
      handoffMessageRu: row.handoffMessageRu,
      handoffMessageTg: row.handoffMessageTg,
      offHoursMessageRu: row.offHoursMessageRu,
      offHoursMessageTg: row.offHoursMessageTg,
      aiAvailable: this.ai.available,
      knowledgeAvailable: this.ai.embeddings !== null,
    };
  }
}
