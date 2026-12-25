'use server';

import { type ChannelItem, type TelegramBusinessLink } from '@javob/shared';
import { revalidatePath } from 'next/cache';
import { type ActionResult, toResult } from '@/lib/action-result';
import { serverApi } from '@/lib/session';

/** Channel actions for owners and admins; the API checks the role again. */

export async function connectTelegramBot(token: string): Promise<ActionResult<ChannelItem>> {
  const result = await toResult(() =>
    serverApi<ChannelItem>('/channels/telegram', {
      method: 'POST',
      body: JSON.stringify({ token: token.trim() }),
    }),
  );
  if (result.ok) revalidatePath('/channels');
  return result;
}

export async function createTelegramBusinessLink(): Promise<ActionResult<TelegramBusinessLink>> {
  return toResult(() =>
    serverApi<TelegramBusinessLink>('/channels/telegram/business-link', { method: 'POST' }),
  );
}

export async function disconnectChannel(id: string): Promise<ActionResult<ChannelItem>> {
  const result = await toResult(() =>
    serverApi<ChannelItem>(`/channels/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  );
  if (result.ok) revalidatePath('/channels');
  return result;
}
