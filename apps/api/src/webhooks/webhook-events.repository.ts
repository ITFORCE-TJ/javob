import { Injectable } from '@nestjs/common';
import { type ChannelMode, type ChannelStatus, type ChannelType } from '@javob/shared';
import { uuidv7 } from '../common/uuid7';
import { type WebhookSource } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface WebhookChannel {
  id: string;
  tenantId: string;
  type: ChannelType;
  mode: ChannelMode;
  status: ChannelStatus;
  webhookSecretHash: string | null;
}

export interface ClaimedEvent {
  id: string;
  source: WebhookSource;
  tenantId: string | null;
  channelId: string | null;
  payload: unknown;
  processedAt: Date | null;
  attempts: number;
}

interface ChannelRow {
  id: string;
  tenant_id: string;
  type: ChannelType;
  mode: ChannelMode;
  status: ChannelStatus;
  webhook_secret_hash: string | null;
}

const toChannel = (row: ChannelRow | undefined): WebhookChannel | null =>
  row
    ? {
        id: row.id,
        tenantId: row.tenant_id,
        type: row.type,
        mode: row.mode,
        status: row.status,
        webhookSecretHash: row.webhook_secret_hash,
      }
    : null;

/**
 * Access to channels and webhook_events before the tenant is known, through the SECURITY DEFINER
 * functions of migration *_webhooks (javob_app cannot read other rows outside withTenant).
 */
@Injectable()
export class WebhookEventsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async channelById(id: string): Promise<WebhookChannel | null> {
    const rows = await this.prisma.$queryRaw<ChannelRow[]>`
      SELECT * FROM webhook_channel_by_id(${id}::uuid)`;
    return toChannel(rows[0]);
  }

  async channelByExternalId(type: ChannelType, externalId: string): Promise<WebhookChannel | null> {
    const rows = await this.prisma.$queryRaw<ChannelRow[]>`
      SELECT * FROM webhook_channel_by_external(${type}::"ChannelType", ${externalId})`;
    return toChannel(rows[0]);
  }

  async insert(source: WebhookSource, channelId: string | null, payload: unknown): Promise<string> {
    const id = uuidv7();
    await this.prisma.$queryRaw`
      SELECT webhook_event_insert(${id}::uuid, ${source}::"WebhookSource", ${channelId}::uuid,
        ${JSON.stringify(payload)}::jsonb)`;
    return id;
  }

  async claim(id: string): Promise<ClaimedEvent | null> {
    const rows = await this.prisma.$queryRaw<
      {
        id: string;
        source: WebhookSource;
        tenant_id: string | null;
        channel_id: string | null;
        payload: unknown;
        processed_at: Date | null;
        attempts: number;
      }[]
    >`SELECT * FROM webhook_event_claim(${id}::uuid)`;
    const row = rows[0];
    return row
      ? {
          id: row.id,
          source: row.source,
          tenantId: row.tenant_id,
          channelId: row.channel_id,
          payload: row.payload,
          processedAt: row.processed_at,
          attempts: row.attempts,
        }
      : null;
  }

  async finish(id: string, channelId: string | null, error: string | null): Promise<void> {
    // The function returns void, which $queryRaw cannot deserialize.
    await this.prisma.$executeRaw`
      SELECT webhook_event_finish(${id}::uuid, ${channelId}::uuid, ${error})`;
  }

  async pending(olderThanSec: number, maxAttempts: number, limit: number): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM webhook_events_pending(${olderThanSec}::int, ${maxAttempts}::int, ${limit}::int)`;
    return rows.map((r) => r.id);
  }

  async purge(olderThanDays: number): Promise<number> {
    const rows = await this.prisma.$queryRaw<{ webhook_events_purge: bigint }[]>`
      SELECT webhook_events_purge(${olderThanDays}::int)`;
    return Number(rows[0]?.webhook_events_purge ?? 0);
  }

  /** Template review result from WhatsApp (message_template_status_update). Rows updated. */
  async setWaTemplateStatus(
    metaTemplateId: string,
    status: 'approved' | 'rejected' | 'pending',
  ): Promise<number> {
    const rows = await this.prisma.$queryRaw<{ wa_template_set_status: number }[]>`
      SELECT wa_template_set_status(${metaTemplateId}, ${status}::"WaTemplateStatus")`;
    return Number(rows[0]?.wa_template_set_status ?? 0);
  }

  /** Instagram channels whose long-lived token should be refreshed now (maintenance). */
  async instagramChannelsExpiring(
    expiresBefore: Date,
    connectedBefore: Date,
    limit: number,
  ): Promise<{ id: string; tenantId: string }[]> {
    const rows = await this.prisma.$queryRaw<{ id: string; tenant_id: string }[]>`
      SELECT * FROM instagram_channels_expiring(${expiresBefore}::timestamptz,
        ${connectedBefore}::timestamptz, ${limit}::int)`;
    return rows.map((r) => ({ id: r.id, tenantId: r.tenant_id }));
  }
}
