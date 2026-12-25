import { type AiSettingsItem, type TemplateItem } from '@javob/shared';
import type { Metadata } from 'next';
import { AiSettingsForm } from '@/components/ai/ai-settings-form';
import { TemplatesManager } from '@/components/ai/templates-manager';
import { PageHeader } from '@/components/page-header';
import { getMe } from '@/lib/me';
import { serverApi } from '@/lib/session';

export const metadata: Metadata = { title: 'AI и шаблоны' };

export default async function AiPage() {
  const [me, settings, templates] = await Promise.all([
    getMe(),
    serverApi<AiSettingsItem>('/ai/settings'),
    serverApi<TemplateItem[]>('/templates'),
  ]);
  const canEdit = me.user.role !== 'operator';
  return (
    <>
      <PageHeader
        title="AI и шаблоны"
        subtitle="Как AI отвечает клиентам и когда передаёт диалог оператору"
      />
      <AiSettingsForm initial={settings} canEdit={canEdit} />
      <TemplatesManager initial={templates} canEdit={canEdit} />
    </>
  );
}
