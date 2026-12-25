'use server';

import {
  type ChannelItem,
  type ConnectWhatsAppInput,
  type OAuthStart,
  type TelegramBusinessLink,
  type WaTemplateItem,
} from '@javob/shared';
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

/** WhatsApp: the code and ids from Embedded Signup (the code lives about 30 seconds). */
export async function connectWhatsApp(
  input: ConnectWhatsAppInput,
): Promise<ActionResult<ChannelItem>> {
  const result = await toResult(() =>
    serverApi<ChannelItem>('/channels/whatsapp', { method: 'POST', body: JSON.stringify(input) }),
  );
  if (result.ok) revalidatePath('/channels');
  return result;
}

/** Instagram / Messenger: the login address with a fresh single-use state. */
export async function startMetaLogin(
  provider: 'instagram' | 'messenger',
): Promise<ActionResult<OAuthStart>> {
  return toResult(() => serverApi<OAuthStart>(`/channels/${provider}/oauth-url`));
}

export async function connectMessengerPage(
  selection: string,
  pageId: string,
): Promise<ActionResult<ChannelItem>> {
  const result = await toResult(() =>
    serverApi<ChannelItem>('/channels/messenger', {
      method: 'POST',
      body: JSON.stringify({ selection, pageId }),
    }),
  );
  if (result.ok) revalidatePath('/channels');
  return result;
}

export async function fetchWaTemplates(
  channelId: string,
  sync = false,
): Promise<ActionResult<WaTemplateItem[]>> {
  return toResult(() =>
    serverApi<WaTemplateItem[]>(
      `/channels/${encodeURIComponent(channelId)}/wa-templates${sync ? '/sync' : ''}`,
      sync ? { method: 'POST' } : {},
    ),
  );
}
