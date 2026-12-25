'use server';

import { type AiSettingsItem, type TemplateItem } from '@javob/shared';
import { revalidatePath } from 'next/cache';
import { type ActionResult, toResult } from '@/lib/action-result';
import { serverApi } from '@/lib/session';

/** AI settings and templates for owners and admins; the API checks the role again. */

export type AiSettingsPatch = Partial<
  Omit<AiSettingsItem, 'defaultModel' | 'aiAvailable' | 'knowledgeAvailable'>
>;

export async function saveAiSettings(
  patch: AiSettingsPatch,
): Promise<ActionResult<AiSettingsItem>> {
  const result = await toResult(() =>
    serverApi<AiSettingsItem>('/ai/settings', { method: 'PUT', body: JSON.stringify(patch) }),
  );
  if (result.ok) revalidatePath('/ai');
  return result;
}

export interface TemplateInput {
  title: string;
  triggerKeywords: string[];
  bodyRu: string | null;
  bodyTg: string | null;
  priority: number;
  isActive: boolean;
}

export async function createTemplate(input: TemplateInput): Promise<ActionResult<TemplateItem>> {
  const result = await toResult(() =>
    serverApi<TemplateItem>('/templates', { method: 'POST', body: JSON.stringify(input) }),
  );
  if (result.ok) revalidatePath('/ai');
  return result;
}

export async function updateTemplate(
  id: string,
  input: Partial<TemplateInput>,
): Promise<ActionResult<TemplateItem>> {
  const result = await toResult(() =>
    serverApi<TemplateItem>(`/templates/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  );
  if (result.ok) revalidatePath('/ai');
  return result;
}

export async function deleteTemplate(id: string): Promise<ActionResult<null>> {
  const result = await toResult(async () => {
    await serverApi<void>(`/templates/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return null;
  });
  if (result.ok) revalidatePath('/ai');
  return result;
}
