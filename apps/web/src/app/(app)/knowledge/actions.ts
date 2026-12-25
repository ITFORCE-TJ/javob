'use server';

import { type KbDocumentItem, type KbSearchResult } from '@javob/shared';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { type ActionResult, toResult } from '@/lib/action-result';
import { toApiError } from '@/lib/api';
import { ACCESS_COOKIE, INTERNAL_API_URL, serverApi } from '@/lib/session';

/** Knowledge base actions for owners and admins; the API checks the role again. */

export async function fetchDocuments(): Promise<ActionResult<KbDocumentItem[]>> {
  return toResult(() => serverApi<KbDocumentItem[]>('/knowledge/documents'));
}

export async function addTextDocument(
  title: string,
  text: string,
): Promise<ActionResult<KbDocumentItem>> {
  const result = await toResult(() =>
    serverApi<KbDocumentItem>('/knowledge/documents/text', {
      method: 'POST',
      body: JSON.stringify({ title, text }),
    }),
  );
  if (result.ok) revalidatePath('/knowledge');
  return result;
}

export async function addUrlDocument(
  url: string,
  title?: string,
): Promise<ActionResult<KbDocumentItem>> {
  const result = await toResult(() =>
    serverApi<KbDocumentItem>('/knowledge/documents/url', {
      method: 'POST',
      body: JSON.stringify({ url, ...(title ? { title } : {}) }),
    }),
  );
  if (result.ok) revalidatePath('/knowledge');
  return result;
}

/** Multipart upload: the file goes from the browser to this server action, then to the API. */
export async function uploadDocument(form: FormData): Promise<ActionResult<KbDocumentItem>> {
  const result = await toResult(async () => {
    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) {
      throw toApiError(400, { error: { code: 'VALIDATION_FAILED', message: 'Выберите файл' } });
    }
    const body = new FormData();
    body.set('file', file, file.name);
    const title = form.get('title');
    if (typeof title === 'string' && title.trim()) body.set('title', title.trim());
    const token = (await cookies()).get(ACCESS_COOKIE)?.value;
    const res = await fetch(`${INTERNAL_API_URL}/api/v1/knowledge/documents/file`, {
      method: 'POST',
      cache: 'no-store',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body,
    });
    const json: unknown = await res.json().catch(() => undefined);
    if (!res.ok) throw toApiError(res.status, json);
    return json as KbDocumentItem;
  });
  if (result.ok) revalidatePath('/knowledge');
  return result;
}

export async function reindexDocument(id: string): Promise<ActionResult<KbDocumentItem>> {
  return toResult(() =>
    serverApi<KbDocumentItem>(`/knowledge/documents/${encodeURIComponent(id)}/reindex`, {
      method: 'POST',
    }),
  );
}

export async function deleteDocument(id: string): Promise<ActionResult<null>> {
  const result = await toResult(async () => {
    await serverApi<void>(`/knowledge/documents/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return null;
  });
  if (result.ok) revalidatePath('/knowledge');
  return result;
}

export async function searchKnowledge(q: string): Promise<ActionResult<KbSearchResult>> {
  return toResult(() => serverApi<KbSearchResult>(`/knowledge/search?q=${encodeURIComponent(q)}`));
}
