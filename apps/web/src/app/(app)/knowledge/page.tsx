import { type AiSettingsItem, type KbDocumentItem } from '@javob/shared';
import type { Metadata } from 'next';
import { KnowledgeManager } from '@/components/knowledge/knowledge-manager';
import { PageHeader } from '@/components/page-header';
import { getMe } from '@/lib/me';
import { serverApi } from '@/lib/session';

export const metadata: Metadata = { title: 'База знаний' };

export default async function KnowledgePage() {
  const [me, documents, settings] = await Promise.all([
    getMe(),
    serverApi<KbDocumentItem[]>('/knowledge/documents'),
    serverApi<AiSettingsItem>('/ai/settings'),
  ]);
  return (
    <>
      <PageHeader title="База знаний" subtitle="Документы, по которым AI отвечает клиентам" />
      <KnowledgeManager
        initial={documents}
        canEdit={me.user.role !== 'operator'}
        available={settings.knowledgeAvailable}
      />
    </>
  );
}
