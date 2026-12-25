'use server';

import {
  type ConversationDetail,
  type ConversationFilter,
  type ConversationListItem,
  type ConversationMode,
  type ConversationPage,
  type MessageItem,
  type MessagePage,
} from '@javob/shared';
import { type ActionResult, toResult } from '@/lib/action-result';
import { serverApi } from '@/lib/session';

/*
 * Inbox server actions: the browser calls these, the web server calls the API with the access
 * token from the httpOnly cookie. The tenant is never sent from the browser.
 */

const id = (value: string) => encodeURIComponent(value);

export async function fetchConversations(
  filter: ConversationFilter,
  status: 'open' | 'closed' = 'open',
  cursor?: string,
): Promise<ActionResult<ConversationPage>> {
  const query = new URLSearchParams({ filter, status, ...(cursor ? { cursor } : {}) });
  return toResult(() => serverApi<ConversationPage>(`/conversations?${query}`));
}

export async function fetchConversation(
  conversationId: string,
): Promise<ActionResult<{ detail: ConversationDetail; messages: MessagePage }>> {
  return toResult(async () => {
    const [detail, messages] = await Promise.all([
      serverApi<ConversationDetail>(`/conversations/${id(conversationId)}`),
      serverApi<MessagePage>(`/conversations/${id(conversationId)}/messages`),
    ]);
    return { detail, messages };
  });
}

export async function fetchOlderMessages(
  conversationId: string,
  before: string,
): Promise<ActionResult<MessagePage>> {
  return toResult(() =>
    serverApi<MessagePage>(
      `/conversations/${id(conversationId)}/messages?before=${encodeURIComponent(before)}`,
    ),
  );
}

export async function sendReply(
  conversationId: string,
  text: string,
): Promise<ActionResult<MessageItem>> {
  return toResult(() =>
    serverApi<MessageItem>(`/conversations/${id(conversationId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),
  );
}

export async function updateConversation(
  conversationId: string,
  patch: { mode?: ConversationMode; status?: 'open' | 'closed'; assignee?: 'me' | null },
): Promise<ActionResult<ConversationDetail>> {
  return toResult(() =>
    serverApi<ConversationDetail>(`/conversations/${id(conversationId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  );
}

export async function markConversationRead(
  conversationId: string,
): Promise<ActionResult<ConversationListItem>> {
  return toResult(() =>
    serverApi<ConversationListItem>(`/conversations/${id(conversationId)}/read`, {
      method: 'POST',
    }),
  );
}

/** Sends the AI draft as written, or with the operator's edit. */
export async function sendDraft(
  conversationId: string,
  text?: string,
): Promise<ActionResult<MessageItem>> {
  return toResult(() =>
    serverApi<MessageItem>(`/conversations/${id(conversationId)}/draft/send`, {
      method: 'POST',
      body: JSON.stringify(text === undefined ? {} : { text }),
    }),
  );
}

export async function rejectDraft(conversationId: string): Promise<ActionResult<null>> {
  return toResult(async () => {
    await serverApi<void>(`/conversations/${id(conversationId)}/draft`, { method: 'DELETE' });
    return null;
  });
}

/** WhatsApp after 24 hours: an approved template with its {{n}} parameters. */
export async function sendTemplate(
  conversationId: string,
  templateId: string,
  params: string[],
): Promise<ActionResult<MessageItem>> {
  return toResult(() =>
    serverApi<MessageItem>(`/conversations/${id(conversationId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ template: { templateId, params } }),
    }),
  );
}
