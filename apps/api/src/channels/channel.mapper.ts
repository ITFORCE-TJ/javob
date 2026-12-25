import { type ChannelItem } from '@javob/shared';
import { type Channel } from '../generated/prisma/client';

export function toChannelItem(c: Channel): ChannelItem {
  return {
    id: c.id,
    type: c.type,
    mode: c.mode,
    name: c.name,
    externalId: c.externalId,
    status: c.status,
    lastError: c.lastError,
    connectedAt: c.connectedAt.toISOString(),
  };
}
