'use client';

import { type TeamMember, type UserRole } from '@javob/shared';
import { ContactAvatar } from '@/components/inbox/avatar';
import { Button } from '@/components/ui/button';
import { Pill } from '@/components/ui/pill';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/cn';
import { type MemberPatch } from '@/app/(app)/team/actions';
import {
  assignableRoles,
  canManageMember,
  canToggleAvailability,
  formatDuration,
  ROLE_LABELS,
} from '@/lib/team-format';

function Label({ children }: { children: string }) {
  return <span className="text-[11.5px] text-muted lg:hidden">{children}</span>;
}

export function OnlineDot({ online }: { online: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'size-2 shrink-0 rounded-full',
        online ? 'bg-ai' : 'border border-muted bg-transparent',
      )}
    />
  );
}

/** One member: a row on wide screens, a small card on phones. */
export function MemberRow({
  member,
  me,
  onPatch,
  onRemove,
}: {
  member: TeamMember;
  me: { id: string; role: UserRole };
  onPatch: (change: MemberPatch) => Promise<boolean>;
  onRemove: () => void;
}) {
  const manageable = canManageMember(me, member);
  const roles = assignableRoles(me.role);
  // The select must also show the member's current role, even one the caller may not give.
  const roleOptions = roles.includes(member.role) ? roles : [member.role, ...roles];
  const isMe = member.id === me.id;

  return (
    <li className="grid grid-cols-2 items-center gap-x-3 gap-y-2 border-b border-line-2 px-5 py-3 last:border-b-0 lg:grid-cols-[minmax(0,1.7fr)_130px_150px_90px_120px_150px]">
      <div className="col-span-2 flex min-w-0 items-center gap-3 lg:col-span-1">
        <ContactAvatar name={member.name} />
        <div className="flex min-w-0 flex-col">
          <span className="flex items-center gap-2">
            <span className="truncate text-[13.5px] font-semibold">
              {member.name}
              {isMe && <span className="font-normal text-muted"> (вы)</span>}
            </span>
          </span>
          <span className="truncate text-[12px] text-muted">{member.email}</span>
          <span className="flex items-center gap-1.5 text-[12px] text-muted">
            <OnlineDot online={member.isOnline} />
            {member.isOnline ? 'В сети' : 'Не в сети'}
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <Label>Роль</Label>
        {manageable && roles.length > 0 ? (
          <>
            <label htmlFor={`role-${member.id}`} className="sr-only">
              Роль: {member.name}
            </label>
            <select
              id={`role-${member.id}`}
              value={member.role}
              onChange={(e) => void onPatch({ role: e.target.value as UserRole })}
              className="h-[38px] w-full rounded-control border border-line bg-panel px-2 text-[13px] text-text outline-none focus-visible:border-ai focus-visible:ring-2 focus-visible:ring-ai/25"
            >
              {roleOptions.map((role) => (
                <option key={role} value={role} disabled={!roles.includes(role)}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
            </select>
          </>
        ) : (
          <span>
            <Pill tone={member.role === 'operator' ? 'operator' : 'neutral'}>
              {ROLE_LABELS[member.role]}
            </Pill>
          </span>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <Label>Принимает диалоги</Label>
        <Switch
          checked={member.isAvailable}
          disabled={!canToggleAvailability(me, member)}
          onChange={(value) => void onPatch({ isAvailable: value })}
          label={`Принимает диалоги: ${member.name}`}
          text={member.isAvailable ? 'Да' : 'Пауза'}
        />
      </div>

      <div className="flex flex-col gap-1">
        <Label>Открытых диалогов</Label>
        <span className="text-[13.5px] tabular-nums">{member.openAssigned}</span>
      </div>

      <div className="flex flex-col gap-1">
        <Label>Медиана ответа</Label>
        <span className="text-[13.5px] tabular-nums">{formatDuration(member.medianReplySec)}</span>
      </div>

      <div className="col-span-2 flex justify-start lg:col-span-1 lg:justify-end">
        {manageable && (
          <Button variant="ghost" onClick={onRemove} aria-label={`Удалить: ${member.name}`}>
            Удалить
          </Button>
        )}
      </div>
    </li>
  );
}
