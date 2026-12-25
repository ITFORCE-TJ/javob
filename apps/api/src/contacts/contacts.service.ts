import { HttpStatus, Injectable } from '@nestjs/common';
import {
  type ChannelType,
  type ContactDetail,
  type ContactDuplicate,
  type ContactListItem,
  type ContactPage,
  WS_EVENTS,
} from '@javob/shared';
import { writeAudit } from '../audit/audit';
import { type AuthContext } from '../auth/auth-context';
import { apiError, notFound } from '../common/errors';
import { isUuid } from '../common/uuid7';
import { conversationInclude, toListItem } from '../conversations/conversation.mapper';
import { type Prisma } from '../generated/prisma/client';
import { PrismaService, type TenantTx } from '../prisma/prisma.service';
import { RealtimePublisher } from '../realtime/realtime.publisher';
import { csvRow } from './csv';
import {
  type ListContactsQuery,
  type MergeContactInput,
  type UpdateContactInput,
} from './contacts.schemas';

const channelSelect = { id: true, type: true, name: true } as const;

const detailInclude = {
  identities: {
    select: { id: true, profileName: true, createdAt: true, channel: { select: channelSelect } },
    orderBy: { createdAt: 'asc' },
  },
  conversations: {
    select: {
      id: true,
      status: true,
      mode: true,
      lastMessageAt: true,
      createdAt: true,
      channel: { select: channelSelect },
    },
    orderBy: [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
    take: 50,
  },
} satisfies Prisma.ContactInclude;

type DetailRow = Prisma.ContactGetPayload<{ include: typeof detailInclude }>;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** Customer cards (CRM-lite): one contact for all channels, tags, notes, merge, export, deletion. */
@Injectable()
export class ContactsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimePublisher,
  ) {}

  async list(auth: AuthContext, q: ListContactsQuery): Promise<ContactPage> {
    const where: Prisma.ContactWhereInput = {
      tenantId: auth.tenantId,
      ...(q.tag ? { tags: { has: q.tag } } : {}),
      ...(q.q
        ? {
            OR: [
              { name: { contains: q.q, mode: 'insensitive' } },
              { phone: { contains: q.q.replace(/[\s()-]/g, '') } },
              { identities: { some: { profileName: { contains: q.q, mode: 'insensitive' } } } },
            ],
          }
        : {}),
    };
    const rows = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      if (q.cursor && !(await tx.contact.count({ where: { ...where, id: q.cursor } }))) return [];
      return tx.contact.findMany({
        where,
        include: {
          identities: { select: { channel: { select: { type: true } } } },
          conversations: {
            select: { lastMessageAt: true },
            orderBy: { lastMessageAt: { sort: 'desc', nulls: 'last' } },
            take: 1,
          },
        },
        orderBy: { id: 'desc' },
        take: q.limit + 1,
        ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      });
    });
    const page = rows.slice(0, q.limit);
    return {
      items: page.map((c): ContactListItem => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        tags: c.tags,
        channelTypes: uniqueTypes(c.identities.map((i) => i.channel.type)),
        lastMessageAt: iso(c.conversations[0]?.lastMessageAt ?? null),
        createdAt: c.createdAt.toISOString(),
      })),
      nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null,
    };
  }

  /** Every tag used in the company (contacts and conversations), for autocomplete. */
  async tags(auth: AuthContext): Promise<string[]> {
    const rows = await this.prisma.withTenant(
      auth.tenantId,
      (tx) =>
        tx.$queryRaw<{ tag: string }[]>`
        SELECT DISTINCT tag FROM (
          SELECT unnest(tags) AS tag FROM contacts WHERE tenant_id = ${auth.tenantId}::uuid
          UNION
          SELECT unnest(tags) AS tag FROM conversations WHERE tenant_id = ${auth.tenantId}::uuid
        ) t
        ORDER BY tag
        LIMIT 500`,
    );
    return rows.map((r) => r.tag);
  }

  async get(auth: AuthContext, id: string): Promise<ContactDetail> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const row = await this.find(tx, auth, id);
      return this.toDetail(tx, auth.tenantId, row);
    });
  }

  async update(auth: AuthContext, id: string, input: UpdateContactInput): Promise<ContactDetail> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const current = await this.find(tx, auth, id);
      await tx.contact.update({
        where: { id: current.id },
        data: {
          ...(input.name !== undefined && { name: input.name }),
          ...(input.phone !== undefined && { phone: input.phone }),
          ...(input.language !== undefined && { language: input.language }),
          ...(input.tags !== undefined && { tags: input.tags }),
          ...(input.notes !== undefined && { notes: input.notes }),
        },
      });
      return this.toDetail(tx, auth.tenantId, await this.find(tx, auth, id));
    });
  }

  /**
   * Merges `sourceId` into `id`: the source's channels (identities) and conversations move over,
   * tags are joined, empty fields are filled from the source, notes are kept, the source is deleted.
   */
  async merge(auth: AuthContext, id: string, input: MergeContactInput): Promise<ContactDetail> {
    if (input.sourceId === id) {
      throw apiError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_FAILED',
        'Cannot merge a contact with itself',
      );
    }
    const { detail, movedConversationIds } = await this.prisma.withTenant(
      auth.tenantId,
      async (tx) => {
        const target = await this.find(tx, auth, id);
        const source = await this.find(tx, auth, input.sourceId);
        const moved = await tx.conversation.findMany({
          where: { tenantId: auth.tenantId, contactId: source.id },
          select: { id: true },
        });
        await tx.contactIdentity.updateMany({
          where: { tenantId: auth.tenantId, contactId: source.id },
          data: { contactId: target.id },
        });
        await tx.conversation.updateMany({
          where: { tenantId: auth.tenantId, contactId: source.id },
          data: { contactId: target.id },
        });
        const notes = [target.notes, source.notes].filter((n): n is string => Boolean(n?.trim()));
        await tx.contact.update({
          where: { id: target.id },
          data: {
            name: target.name ?? source.name,
            phone: target.phone ?? source.phone,
            language: target.language ?? source.language,
            tags: [...new Set([...target.tags, ...source.tags])].slice(0, 20),
            notes: notes.length ? notes.join('\n\n').slice(0, 8000) : null,
          },
        });
        await tx.contact.delete({ where: { id: source.id } });
        await writeAudit(tx, {
          tenantId: auth.tenantId,
          userId: auth.userId,
          action: 'contact.merged',
          entity: 'contact',
          entityId: target.id,
          data: { sourceId: source.id, conversations: moved.length },
        });
        return {
          detail: await this.toDetail(tx, auth.tenantId, await this.find(tx, auth, id)),
          movedConversationIds: moved.map((m) => m.id),
        };
      },
    );
    await this.realtime.publish(auth.tenantId, WS_EVENTS.contactMerged, {
      sourceId: input.sourceId,
      targetId: id,
    });
    await this.publishConversations(auth.tenantId, movedConversationIds);
    return detail;
  }

  /** Data deletion on request: the contact, its conversations and messages (owners and admins). */
  async remove(auth: AuthContext, id: string): Promise<void> {
    await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const contact = await this.find(tx, auth, id);
      const conversations = await tx.conversation.count({
        where: { tenantId: auth.tenantId, contactId: contact.id },
      });
      await tx.contact.delete({ where: { id: contact.id } });
      await writeAudit(tx, {
        tenantId: auth.tenantId,
        userId: auth.userId,
        action: 'contact.deleted',
        entity: 'contact',
        entityId: contact.id,
        data: { conversations },
      });
    });
  }

  /** CSV of all contacts (owners and admins). */
  async exportCsv(auth: AuthContext): Promise<string> {
    const lines = [
      csvRow(['name', 'phone', 'language', 'tags', 'channels', 'notes', 'created_at']),
    ];
    let cursor: string | undefined;
    for (;;) {
      const rows = await this.prisma.withTenant(auth.tenantId, (tx) =>
        tx.contact.findMany({
          where: { tenantId: auth.tenantId },
          include: { identities: { select: { channel: { select: { type: true } } } } },
          orderBy: { id: 'asc' },
          take: 1000,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        }),
      );
      for (const c of rows) {
        lines.push(
          csvRow([
            c.name,
            c.phone,
            c.language,
            c.tags.join('; '),
            uniqueTypes(c.identities.map((i) => i.channel.type)).join('; '),
            c.notes,
            c.createdAt.toISOString(),
          ]),
        );
      }
      if (rows.length < 1000) break;
      cursor = rows.at(-1)!.id;
    }
    await this.prisma.withTenant(auth.tenantId, (tx) =>
      writeAudit(tx, {
        tenantId: auth.tenantId,
        userId: auth.userId,
        action: 'contacts.exported',
        entity: 'contact',
        data: { rows: lines.length - 1 },
      }),
    );
    return `\uFEFF${lines.join('\r\n')}\r\n`;
  }

  private async find(tx: TenantTx, auth: AuthContext, id: string): Promise<DetailRow> {
    if (!isUuid(id)) throw notFound('Contact not found');
    const row = await tx.contact.findFirst({
      where: { id, tenantId: auth.tenantId },
      include: detailInclude,
    });
    if (!row) throw notFound('Contact not found');
    return row;
  }

  private async toDetail(tx: TenantTx, tenantId: string, c: DetailRow): Promise<ContactDetail> {
    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      language: c.language,
      tags: c.tags,
      notes: c.notes,
      createdAt: c.createdAt.toISOString(),
      identities: c.identities.map((i) => ({
        id: i.id,
        channel: i.channel,
        profileName: i.profileName,
        createdAt: i.createdAt.toISOString(),
      })),
      conversations: c.conversations.map((v) => ({
        id: v.id,
        channel: v.channel,
        status: v.status,
        mode: v.mode,
        lastMessageAt: iso(v.lastMessageAt),
        createdAt: v.createdAt.toISOString(),
      })),
      duplicates: await this.duplicates(tx, tenantId, c),
    };
  }

  /** Probably the same person: the same phone, or exactly the same name from another channel. */
  private async duplicates(
    tx: TenantTx,
    tenantId: string,
    c: DetailRow,
  ): Promise<ContactDuplicate[]> {
    const ors: Prisma.ContactWhereInput[] = [];
    if (c.phone) ors.push({ phone: c.phone });
    const name = c.name?.trim();
    if (name && name.length >= 3) ors.push({ name: { equals: name, mode: 'insensitive' } });
    if (ors.length === 0) return [];
    const rows = await tx.contact.findMany({
      where: { tenantId, id: { not: c.id }, OR: ors },
      include: { identities: { select: { channel: { select: { type: true } } } } },
      take: 5,
      orderBy: { id: 'desc' },
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      phone: r.phone,
      reason: c.phone && r.phone === c.phone ? ('phone' as const) : ('name' as const),
      channelTypes: uniqueTypes(r.identities.map((i) => i.channel.type)),
    }));
  }

  private async publishConversations(tenantId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const rows = await this.prisma.withTenant(tenantId, (tx) =>
      tx.conversation.findMany({
        where: { tenantId, id: { in: ids } },
        include: conversationInclude,
      }),
    );
    for (const row of rows) {
      await this.realtime.publish(tenantId, WS_EVENTS.conversationUpdated, toListItem(row));
    }
  }
}

function uniqueTypes(types: ChannelType[]): ChannelType[] {
  return [...new Set(types)];
}
