'use server';

import {
  type ContactDetail,
  type ConversationDetail,
  type ConversationFilter,
  type ConversationListItem,
  type ConversationMode,
  type ConversationNoteItem,
  type ConversationPage,
  type Language,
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

export interface OpenedConversation {
  detail: ConversationDetail;
  messages: MessagePage;
  notes: ConversationNoteItem[];
}

/** Conversation, its latest messages and internal notes (notes failing to load do not block it). */
export async function loadConversation(conversationId: string): Promise<OpenedConversation> {
  const [detail, messages, notes] = await Promise.all([
    serverApi<ConversationDetail>(`/conversations/${id(conversationId)}`),
    serverApi<MessagePage>(`/conversations/${id(conversationId)}/messages`),
    serverApi<ConversationNoteItem[]>(`/conversations/${id(conversationId)}/notes`).catch(
      () => [] as ConversationNoteItem[],
    ),
  ]);
  return { detail, messages, notes };
}

export async function fetchConversation(
  conversationId: string,
): Promise<ActionResult<OpenedConversation>> {
  return toResult(() => loadConversation(conversationId));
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
  patch: {
    mode?: ConversationMode;
    status?: 'open' | 'closed';
    /** 'me', another user's id (owner/admin only) or null to put it back in the queue. */
    assignee?: string | null;
    tags?: string[];
  },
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

// ---------- Internal notes ----------

export async function addNote(
  conversationId: string,
  text: string,
): Promise<ActionResult<ConversationNoteItem>> {
  return toResult(() =>
    serverApi<ConversationNoteItem>(`/conversations/${id(conversationId)}/notes`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),
  );
}

export async function deleteNote(
  conversationId: string,
  noteId: string,
): Promise<ActionResult<null>> {
  return toResult(async () => {
    await serverApi<void>(`/conversations/${id(conversationId)}/notes/${id(noteId)}`, {
      method: 'DELETE',
    });
    return null;
  });
}

// ---------- Customer card ----------

export async function fetchContact(contactId: string): Promise<ActionResult<ContactDetail>> {
  return toResult(() => serverApi<ContactDetail>(`/contacts/${id(contactId)}`));
}

/** An emptied name or phone is sent as null (cleared). */
export interface ContactPatch {
  name?: string | null;
  phone?: string | null;
  language?: Language | null;
  tags?: string[];
  notes?: string | null;
}

export async function updateContact(
  contactId: string,
  patch: ContactPatch,
): Promise<ActionResult<ContactDetail>> {
  return toResult(() =>
    serverApi<ContactDetail>(`/contacts/${id(contactId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  );
}

/** Moves the other card's channels and conversations into this one; the other card is deleted. */
export async function mergeContact(
  targetId: string,
  sourceId: string,
): Promise<ActionResult<ContactDetail>> {
  return toResult(() =>
    serverApi<ContactDetail>(`/contacts/${id(targetId)}/merge`, {
      method: 'POST',
      body: JSON.stringify({ sourceId }),
    }),
  );
}

/** Data deletion request: the contact with all conversations and messages (owner/admin). */
export async function deleteContact(contactId: string): Promise<ActionResult<null>> {
  return toResult(async () => {
    await serverApi<void>(`/contacts/${id(contactId)}`, { method: 'DELETE' });
    return null;
  });
}

export async function fetchContactTags(): Promise<ActionResult<string[]>> {
  return toResult(() => serverApi<string[]>('/contacts/tags'));
}
