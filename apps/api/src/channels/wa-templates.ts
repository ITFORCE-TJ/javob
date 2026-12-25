import { type WaTemplateItem } from '@javob/shared';
import { type WaTemplate } from '../generated/prisma/client';

/** {{1}}, {{2}}... in a template body. */
export function templateParamCount(body: string): number {
  let max = 0;
  for (const m of body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) max = Math.max(max, Number(m[1]));
  return max;
}

/** Body text of a template with {{n}} replaced by the parameters (for the inbox). */
export function renderTemplate(body: string, params: readonly string[]): string {
  return body.replace(/\{\{\s*(\d+)\s*\}\}/g, (all, n: string) => params[Number(n) - 1] ?? all);
}

export function templateBody(components: unknown): string {
  if (!Array.isArray(components)) return '';
  const body = components.find(
    (c: unknown) => (c as { type?: string } | null)?.type?.toUpperCase() === 'BODY',
  ) as { text?: string } | undefined;
  return typeof body?.text === 'string' ? body.text : '';
}

export function toWaTemplateItem(t: WaTemplate): WaTemplateItem {
  const body = templateBody(t.components);
  return {
    id: t.id,
    channelId: t.channelId,
    name: t.name,
    language: t.language,
    category: t.category,
    status: t.status,
    body,
    paramCount: templateParamCount(body),
  };
}
