import { type PlanUsage, type TeamMember, type TeamSettings } from '@javob/shared';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/page-header';
import { AssignmentSettingsCard } from '@/components/team/assignment-settings-card';
import { CompanyDataCard } from '@/components/team/company-data-card';
import { PlanUsageCard } from '@/components/team/plan-usage-card';
import { TeamManager } from '@/components/team/team-manager';
import { getMe } from '@/lib/me';
import { serverApi } from '@/lib/session';

export const metadata: Metadata = { title: 'Команда' };

export default async function TeamPage() {
  const me = await getMe();
  const canManage = me.user.role !== 'operator';
  const [members, usage, settings] = await Promise.all([
    serverApi<TeamMember[]>('/users'),
    serverApi<PlanUsage>('/company/usage').catch(() => null),
    serverApi<TeamSettings>('/company/team-settings').catch(() => null),
  ]);
  return (
    <>
      <PageHeader
        title="Команда"
        subtitle={
          canManage
            ? 'Сотрудники, роли и как диалоги распределяются между операторами'
            : 'Кто сейчас в сети и принимает диалоги'
        }
      />
      {(usage || settings) && (
        <div className="grid gap-[22px] lg:grid-cols-2">
          {usage && <PlanUsageCard usage={usage} />}
          {settings && <AssignmentSettingsCard initial={settings} canEdit={canManage} />}
        </div>
      )}
      <TeamManager
        initial={members}
        me={{ id: me.user.id, role: me.user.role }}
        usersLimit={
          usage
            ? { used: usage.usage.users, limit: usage.limits.users, planName: usage.planName }
            : null
        }
      />
      {canManage && <CompanyDataCard slug={me.tenant.slug} isOwner={me.user.role === 'owner'} />}
    </>
  );
}
