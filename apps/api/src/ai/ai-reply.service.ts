import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type HandoffCreatedEvent,
  type HandoffReason,
  type Language,
  planOf,
  WS_EVENTS,
} from '@javob/shared';
import { ENV } from '../config/config.module';
import { type Env } from '../config/env';
import { AssignmentService } from '../team/assignment.service';
import { loadConversation } from '../conversations/conversations.service';
import { toListItem, toMessageItem } from '../conversations/conversation.mapper';
import { Prisma } from '../generated/prisma/client';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { PrismaService, type TenantTx } from '../prisma/prisma.service';
import { QueueService } from '../queues/queues.module';
import { RealtimePublisher } from '../realtime/realtime.publisher';
import { AiProviders } from './ai-providers.module';
import { type AiSettingsRow, loadAiSettings } from './ai-settings.service';
import { decide, type Decision } from './decide';
import { type PromptHistoryItem } from './prompt';
import { estimateCostUsd } from './providers/pricing';
import { detectLanguage } from './text';
import { isWithinWorkingHours, parseWorkingHours } from './working-hours';

export type AiReplyOutcome =
  'disabled' | 'skipped' | 'replied' | 'drafted' | 'handed-off' | 'failed';

/** Raised for an unusable answer below the limit, so BullMQ runs the job once more. */
export class AiRetryError extends Error {}

const HISTORY_LIMIT = 12;

interface Loaded {
  conversation: NonNullable<Awaited<ReturnType<typeof loadConversation>>>;
  tenant: { name: string; timezone: string; defaultLanguage: Language };
  contactLanguage: Language | null;
  settings: AiSettingsRow;
  templates: Prisma.TemplateGetPayload<object>[];
  latest: { id: string; text: string }[];
  history: PromptHistoryItem[];
  /** Id of the company's last sent message (UUID v7, so later messages have greater ids). */
  lastOutboundId: string | null;
  /** The plan's monthly AI replies are used up: the AI only drafts (spec: messages are never lost). */
  forceDraft: boolean;
  /** The company's AI spending for today reached AI_DAILY_BUDGET_USD. */
  overBudget: boolean;
}

/**
 * ai-reply worker step: reads the conversation, runs `decide` and acts on the decision (send a
 * reply, save a draft, or hand the conversation to an operator). Every attempt writes ai_runs.
 */
@Injectable()
export class AiReplyService {
  private readonly logger = new Logger(AiReplyService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiProviders,
    private readonly knowledge: KnowledgeService,
    private readonly queues: QueueService,
    private readonly realtime: RealtimePublisher,
    private readonly assignment: AssignmentService,
    @Inject(ENV) private readonly env: Pick<Env, 'AI_DAILY_BUDGET_USD'>,
  ) {}

  async process(tenantId: string, conversationId: string): Promise<AiReplyOutcome> {
    const llm = this.ai.llm;
    if (!llm || !this.ai.available) return 'disabled';
    const loaded = await this.prisma.withTenant(tenantId, (tx) =>
      this.load(tx, tenantId, conversationId),
    );
    if (!loaded) return 'skipped';

    const latestText = loaded.latest.map((m) => m.text).join('\n');
    const language = detectLanguage(
      latestText,
      loaded.contactLanguage ?? loaded.tenant.defaultLanguage,
    );
    if (loaded.overBudget) {
      return this.apply(
        tenantId,
        loaded,
        {
          kind: 'handoff',
          source: 'rules',
          reason: 'budget',
          details: 'Дневной лимит расхода AI исчерпан; AI снова ответит завтра',
          model: loaded.settings.model ?? this.ai.defaultModel,
        },
        language,
      );
    }
    const decision = await decide(
      {
        latest: latestText,
        history: loaded.history,
        language,
        companyName: loaded.tenant.name,
        persona: loaded.settings.personaPrompt,
        model: loaded.settings.model ?? this.ai.defaultModel,
        confidenceThreshold: loaded.settings.confidenceThreshold,
        tenantHandoffKeywords: loaded.settings.handoffKeywords,
        templates: loaded.templates,
        failuresInRow: loaded.conversation.aiFailuresInRow,
      },
      { llm, search: (text) => this.knowledge.searchForPrompt(tenantId, text) },
    );
    return this.apply(tenantId, loaded, decision, language);
  }

  /** Last attempt failed with an error (API down, timeout): the customer still gets a person. */
  async handOffAfterError(tenantId: string, conversationId: string, error: string): Promise<void> {
    const loaded = await this.prisma.withTenant(tenantId, (tx) =>
      this.load(tx, tenantId, conversationId),
    );
    if (!loaded) return;
    const language = loaded.contactLanguage ?? loaded.tenant.defaultLanguage;
    await this.apply(
      tenantId,
      loaded,
      {
        kind: 'handoff',
        source: 'rules',
        reason: 'error',
        details: `Ошибка AI: ${error.slice(0, 200)}`,
        model: loaded.settings.model ?? this.ai.defaultModel,
      },
      language,
    );
  }

  private async load(
    tx: TenantTx,
    tenantId: string,
    conversationId: string,
  ): Promise<Loaded | null> {
    const conversation = await loadConversation(tx, tenantId, conversationId);
    if (
      !conversation ||
      conversation.status === 'closed' ||
      conversation.mode === 'human' ||
      conversation.assigneeId
    ) {
      return null;
    }
    const channel = await tx.channel.findFirst({
      where: { id: conversation.channelId, tenantId },
      select: { status: true },
    });
    if (channel?.status !== 'active') return null;

    // One transaction = one connection: queries run one after another.
    const tenant = await tx.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { name: true, timezone: true, defaultLanguage: true, plan: true },
    });
    const now = new Date();
    const usage = await tx.usageCounter.findUnique({
      where: { tenantId_period: { tenantId, period: now.toISOString().slice(0, 7) } },
      select: { aiReplies: true },
    });
    const budget = this.env.AI_DAILY_BUDGET_USD;
    const spentToday =
      budget > 0
        ? await tx.aiRun.aggregate({
            where: {
              tenantId,
              createdAt: { gte: new Date(now.toISOString().slice(0, 10) + 'T00:00:00Z') },
            },
            _sum: { costUsd: true },
          })
        : null;
    const contact = await tx.contact.findFirst({
      where: { id: conversation.contactId, tenantId },
      select: { language: true },
    });
    const settings = await loadAiSettings(tx, tenantId);
    const templates = await tx.template.findMany({
      where: { tenantId, isActive: true },
      take: 200,
    });
    // Insertion order (UUID v7 ids), not created_at: channels give whole-second timestamps,
    // so a customer message can carry an earlier time than a reply we stored just before it.
    const recent = await tx.message.findMany({
      where: { tenantId, conversationId, isDraft: false },
      orderBy: { id: 'desc' },
      take: 40,
      select: { id: true, direction: true, text: true },
    });

    // The customer's messages since the company last wrote: answered together.
    const latest: { id: string; text: string }[] = [];
    let i = 0;
    for (; i < recent.length && recent[i]!.direction === 'in'; i += 1) {
      const m = recent[i]!;
      if (m.text?.trim()) latest.unshift({ id: m.id, text: m.text.trim() });
    }
    if (latest.length === 0) return null; // already answered, or only photos/stickers
    const history = recent
      .slice(i, i + HISTORY_LIMIT)
      .reverse()
      .filter((m) => m.text?.trim())
      .map((m) => ({
        from: m.direction === 'in' ? ('customer' as const) : ('company' as const),
        text: m.text!.trim(),
      }));
    return {
      conversation,
      tenant,
      contactLanguage: contact?.language ?? null,
      settings,
      templates,
      latest,
      history,
      lastOutboundId: recent[i]?.id ?? null,
      forceDraft: (usage?.aiReplies ?? 0) >= planOf(tenant.plan).limits.aiRepliesPerMonth,
      overBudget: budget > 0 && Number(spentToday?._sum.costUsd ?? 0) >= budget,
    };
  }

  private async apply(
    tenantId: string,
    loaded: Loaded,
    decision: Decision,
    language: Language,
  ): Promise<AiReplyOutcome> {
    const conversationId = loaded.conversation.id;
    const lastCustomerMessageId = loaded.latest.at(-1)?.id ?? null;
    const llmFacts =
      decision.kind === 'reply' && decision.source === 'template'
        ? null
        : 'usage' in decision && decision.usage
          ? decision
          : null;
    const model =
      (llmFacts && 'model' in llmFacts ? llmFacts.model : undefined) ??
      loaded.settings.model ??
      this.ai.defaultModel;
    const cost = llmFacts?.usage ? estimateCostUsd(model, llmFacts.usage) : 0;
    const now = new Date();
    const period = now.toISOString().slice(0, 7);

    const result = await this.prisma.withTenant(tenantId, async (tx) => {
      // The operator may have taken over, or the company wrote, while the model was thinking.
      const current = await tx.conversation.findFirst({
        where: { id: conversationId, tenantId },
        select: {
          mode: true,
          assigneeId: true,
          status: true,
          channelId: true,
          aiFailuresInRow: true,
        },
      });
      const newerOutbound = await tx.message.count({
        where: {
          tenantId,
          conversationId,
          direction: 'out',
          isDraft: false,
          ...(loaded.lastOutboundId ? { id: { gt: loaded.lastOutboundId } } : {}),
        },
      });
      if (
        !current ||
        current.mode === 'human' ||
        current.assigneeId ||
        current.status === 'closed' ||
        newerOutbound > 0
      ) {
        return null;
      }
      const draftMode = current.mode === 'ai_draft' || loaded.forceDraft;

      const runDecision =
        decision.kind === 'reply'
          ? draftMode
            ? ('draft' as const)
            : ('reply' as const)
          : decision.kind === 'failure'
            ? ('failed' as const)
            : ('handoff' as const);
      await tx.aiRun.create({
        data: {
          tenantId,
          conversationId,
          messageId: lastCustomerMessageId,
          model: decision.kind === 'reply' && decision.source === 'template' ? 'template' : model,
          tokensIn:
            (llmFacts?.usage?.inputTokens ?? 0) +
            (llmFacts?.usage?.cacheReadTokens ?? 0) +
            (llmFacts?.usage?.cacheWriteTokens ?? 0),
          tokensOut: llmFacts?.usage?.outputTokens ?? 0,
          costUsd: new Prisma.Decimal(cost),
          confidence: llmFacts?.confidence ?? null,
          decision: runDecision,
          usedChunkIds: llmFacts?.chunkIds ?? [],
          latencyMs: llmFacts?.latencyMs ?? null,
          source: decision.kind === 'failure' ? 'llm' : decision.source,
          templateId:
            decision.kind === 'reply' && decision.source === 'template'
              ? decision.templateId
              : null,
          handoffReason: decision.kind === 'handoff' ? decision.reason : null,
          reason:
            decision.kind === 'reply'
              ? decision.source === 'template'
                ? `Шаблон по слову «${decision.keyword}»`
                : decision.modelReason
              : decision.details,
        },
      });
      if (cost > 0 || decision.kind === 'reply') {
        await tx.usageCounter.upsert({
          where: { tenantId_period: { tenantId, period } },
          create: {
            tenantId,
            period,
            aiReplies: decision.kind === 'reply' ? 1 : 0,
            aiCostUsd: new Prisma.Decimal(cost),
          },
          update: {
            ...(decision.kind === 'reply' ? { aiReplies: { increment: 1 } } : {}),
            aiCostUsd: { increment: new Prisma.Decimal(cost) },
          },
        });
      }
      if (!loaded.contactLanguage) {
        await tx.contact.updateMany({
          where: { id: loaded.conversation.contactId, tenantId, language: null },
          data: { language },
        });
      }

      if (decision.kind === 'failure') {
        await tx.conversation.update({
          where: { id: conversationId },
          data: { aiFailuresInRow: { increment: 1 } },
        });
        return { outcome: 'failed' as const };
      }

      if (decision.kind === 'reply') {
        await tx.message.deleteMany({ where: { tenantId, conversationId, isDraft: true } });
        const message = await tx.message.create({
          data: {
            tenantId,
            conversationId,
            channelId: current.channelId,
            direction: 'out',
            senderType: 'ai',
            text: decision.text,
            deliveryStatus: 'pending',
            isDraft: draftMode,
            createdAt: now,
          },
        });
        await tx.conversation.update({
          where: { id: conversationId },
          data: draftMode ? { aiFailuresInRow: 0 } : { aiFailuresInRow: 0, lastMessageAt: now },
        });
        const conversation = (await loadConversation(tx, tenantId, conversationId))!;
        return {
          outcome: draftMode ? ('drafted' as const) : ('replied' as const),
          message,
          conversation,
        };
      }

      // Handoff: the AI stops; in automatic mode the customer is told a person will answer.
      await tx.conversation.update({
        where: { id: conversationId },
        data: { mode: 'human', aiFailuresInRow: 0 },
      });
      await tx.message.deleteMany({ where: { tenantId, conversationId, isDraft: true } });
      const handoff = await tx.handoff.create({
        data: { tenantId, conversationId, reason: decision.reason, details: decision.details },
      });
      let message: Prisma.MessageGetPayload<object> | null = null;
      if (!draftMode) {
        const inHours = isWithinWorkingHours(
          parseWorkingHours(loaded.settings.workingHours),
          loaded.tenant.timezone,
          now,
        );
        const text = handoffText(loaded.settings, language, inHours);
        message = await tx.message.create({
          data: {
            tenantId,
            conversationId,
            channelId: current.channelId,
            direction: 'out',
            senderType: 'ai',
            text,
            deliveryStatus: 'pending',
            createdAt: now,
          },
        });
        await tx.conversation.update({
          where: { id: conversationId },
          data: { lastMessageAt: now },
        });
      }
      const conversation = (await loadConversation(tx, tenantId, conversationId))!;
      return { outcome: 'handed-off' as const, message, conversation, handoff };
    });

    if (!result) return 'skipped';
    if (result.outcome === 'failed') {
      throw new AiRetryError(decision.kind === 'failure' ? decision.details : 'unusable answer');
    }
    const { message, conversation } = result;
    if (message && !message.isDraft) await this.send(tenantId, message.id);
    if (message) {
      await this.realtime.publish(
        tenantId,
        message.isDraft ? WS_EVENTS.aiDraft : WS_EVENTS.messageCreated,
        toMessageItem(message),
      );
    }
    if ('handoff' in result && result.handoff) {
      const event: HandoffCreatedEvent = {
        id: result.handoff.id,
        conversationId,
        reason: result.handoff.reason as HandoffReason,
        details: result.handoff.details,
        createdAt: result.handoff.createdAt.toISOString(),
      };
      await this.realtime.publish(tenantId, WS_EVENTS.handoffCreated, event);
    }
    await this.realtime.publish(tenantId, WS_EVENTS.conversationUpdated, toListItem(conversation));
    if ('handoff' in result && result.handoff) {
      await this.assignment.tryAutoAssign(tenantId, conversationId);
    }
    return result.outcome;
  }

  private async send(tenantId: string, messageId: string): Promise<void> {
    try {
      await this.queues.enqueueOutbound(tenantId, messageId);
    } catch (error) {
      this.logger.error(`Could not enqueue AI message ${messageId}: ${String(error)}`);
      await this.prisma.withTenant(tenantId, (tx) =>
        tx.message.update({
          where: { id: messageId },
          data: { deliveryStatus: 'failed', errorCode: 'QUEUE_UNAVAILABLE' },
        }),
      );
    }
  }
}

function handoffText(settings: AiSettingsRow, language: Language, inHours: boolean): string {
  if (!inHours) return language === 'tg' ? settings.offHoursMessageTg : settings.offHoursMessageRu;
  return language === 'tg' ? settings.handoffMessageTg : settings.handoffMessageRu;
}
