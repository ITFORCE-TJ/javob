'use client';

import { type PresenceEvent, type TeamMember, type UserRole } from '@javob/shared';
import { useCallback, useState } from 'react';
import {
  fetchMembers,
  removeMember,
  updateMember,
  type MemberPatch,
} from '@/app/(app)/team/actions';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useRealtime } from '@/lib/realtime';
import { assignableRoles } from '@/lib/team-format';
import { AddMemberForm } from './add-member-form';
import { MemberRow } from './member-row';

const ERRORS: Record<string, string> = {
  FORBIDDEN: 'Нет прав на это действие',
  NOT_FOUND: 'Сотрудник уже удалён',
  CONFLICT: 'Нельзя: в компании должен остаться владелец',
  VALIDATION_FAILED: 'Проверьте значения',
};

/** Members list with live online status, availability toggles and management for owner/admin. */
export function TeamManager({
  initial,
  me,
  usersLimit,
}: {
  initial: TeamMember[];
  me: { id: string; role: UserRole };
  usersLimit: { used: number; limit: number; planName: string } | null;
}) {
  const [members, setMembers] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<TeamMember | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const canManage = me.role !== 'operator';

  const reload = useCallback(async () => {
    const result = await fetchMembers();
    if (result.ok) setMembers(result.data);
  }, []);

  const { connected } = useRealtime({
    presence: ((event: PresenceEvent) => {
      setMembers((list) =>
        list.map((m) => (m.id === event.userId ? { ...m, isOnline: event.isOnline } : m)),
      );
    }) as (data: never) => void,
    onConnect: () => void reload(),
  });

  async function patch(member: TeamMember, change: MemberPatch): Promise<boolean> {
    setError(null);
    const before = members;
    setMembers((list) => list.map((m) => (m.id === member.id ? { ...m, ...change } : m)));
    const result = await updateMember(member.id, change);
    if (!result.ok) {
      setMembers(before);
      setError(ERRORS[result.error.code] ?? 'Не удалось сохранить изменения');
      return false;
    }
    setMembers((list) => list.map((m) => (m.id === member.id ? result.data : m)));
    return true;
  }

  async function confirmRemove() {
    if (!removing) return;
    setRemoveBusy(true);
    setRemoveError(null);
    const result = await removeMember(removing.id);
    setRemoveBusy(false);
    if (!result.ok && result.error.code !== 'NOT_FOUND') {
      return setRemoveError(ERRORS[result.error.code] ?? 'Не удалось удалить сотрудника');
    }
    setMembers((list) => list.filter((m) => m.id !== removing.id));
    setRemoving(null);
  }

  const online = members.filter((m) => m.isOnline).length;

  return (
    <>
      <Card className="flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4">
          <div className="flex flex-col gap-0.5">
            <h2 className="font-display text-base font-semibold">Сотрудники</h2>
            <p className="text-[12.5px] text-muted">
              {members.length} в команде · {online} в сети
              {!connected && ' · статус обновится после переподключения'}
            </p>
          </div>
          {error && (
            <p role="alert" className="text-[12.5px] text-bad">
              {error}
            </p>
          )}
        </div>
        <div
          aria-hidden="true"
          className="hidden grid-cols-[minmax(0,1.7fr)_130px_150px_90px_120px_150px] gap-3 border-b border-line bg-panel-2 px-5 py-2 text-[11.5px] font-semibold uppercase tracking-[0.05em] text-muted lg:grid"
        >
          <span>Сотрудник</span>
          <span>Роль</span>
          <span>Принимает диалоги</span>
          <span>Открытых</span>
          <span>Медиана ответа</span>
          <span />
        </div>
        <ul aria-label="Сотрудники" className="flex flex-col">
          {members.map((member) => (
            <MemberRow
              key={member.id}
              member={member}
              me={me}
              onPatch={(change) => patch(member, change)}
              onRemove={() => {
                setRemoveError(null);
                setRemoving(member);
              }}
            />
          ))}
        </ul>
      </Card>
      {canManage && (
        <AddMemberForm
          roles={assignableRoles(me.role)}
          usersLimit={usersLimit ? { ...usersLimit, used: members.length } : null}
          onAdded={(member) => setMembers((list) => [...list, member])}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        title="Удалить сотрудника?"
        confirmLabel="Удалить"
        danger
        busy={removeBusy}
        error={removeError}
        onConfirm={() => void confirmRemove()}
        onCancel={() => setRemoving(null)}
      >
        {removing?.name} ({removing?.email}) больше не сможет войти в Javob. Переписка с клиентами
        сохранится.
      </ConfirmDialog>
    </>
  );
}
