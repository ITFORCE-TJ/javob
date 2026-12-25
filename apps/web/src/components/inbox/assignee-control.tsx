'use client';

import { type TeamMember, type UserRole } from '@javob/shared';
import { Button } from '@/components/ui/button';

/**
 * Who leads the conversation. Owners and admins pick anyone; an operator takes an unassigned
 * conversation or lets go of their own.
 */
export function AssigneeControl({
  assigneeId,
  members,
  me,
  disabled,
  onAssign,
}: {
  assigneeId: string | null;
  members: TeamMember[];
  me: { id: string; role: UserRole };
  disabled?: boolean;
  onAssign: (assignee: string | null) => void;
}) {
  if (me.role !== 'operator') {
    const known = assigneeId === null || members.some((m) => m.id === assigneeId);
    return (
      <div className="flex items-center">
        <label htmlFor="conversation-assignee" className="sr-only">
          Ответственный
        </label>
        <select
          id="conversation-assignee"
          value={assigneeId ?? ''}
          disabled={disabled}
          onChange={(e) => {
            const value = e.target.value;
            onAssign(value === '' ? null : value === me.id ? 'me' : value);
          }}
          className="h-[38px] max-w-[200px] rounded-control border border-line bg-panel px-2 text-[13px] text-text outline-none focus-visible:border-ai focus-visible:ring-2 focus-visible:ring-ai/25 disabled:opacity-60"
        >
          <option value="">Не назначен</option>
          {!known && assigneeId && <option value={assigneeId}>Другой сотрудник</option>}
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.isOnline ? '● ' : '○ '}
              {m.name}
              {m.id === me.id ? ' (вы)' : ''}
            </option>
          ))}
        </select>
      </div>
    );
  }
  if (assigneeId === null) {
    return (
      <Button variant="default" disabled={disabled} onClick={() => onAssign('me')}>
        Взять
      </Button>
    );
  }
  if (assigneeId === me.id) {
    return (
      <Button variant="ghost" disabled={disabled} onClick={() => onAssign(null)}>
        Отпустить
      </Button>
    );
  }
  return null;
}
