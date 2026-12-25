import { PLAN_WARN_SHARE, type PlanUsage, type TeamMember, type UserRole } from '@javob/shared';

export const ROLE_LABELS: Record<UserRole, string> = {
  owner: 'Владелец',
  admin: 'Администратор',
  operator: 'Оператор',
};

/** "45 с", "1 мин 20 с", "2 ч 5 мин"; "—" when there is no value. */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  const total = Math.round(seconds);
  if (total < 60) return `${total} с`;
  if (total < 3600) {
    const m = Math.floor(total / 60);
    const s = total % 60;
    return s ? `${m} мин ${s} с` : `${m} мин`;
  }
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  return m ? `${h} ч ${m} мин` : `${h} ч`;
}

/** 0..1 -> "64%"; "—" when there is no base. */
export function formatShare(share: number | null | undefined): string {
  if (share === null || share === undefined || !Number.isFinite(share)) return '—';
  return `${Math.round(share * 100)}%`;
}

const numberFormat = new Intl.NumberFormat('ru-RU');
const usdFormat = new Intl.NumberFormat('ru-RU', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatNumber(value: number): string {
  return numberFormat.format(value);
}

export function formatUsd(value: number): string {
  return usdFormat.format(value);
}

/** Used share of a limit, 0..1 (clamped); 0 for a missing or zero limit. */
export function usageShare(used: number, limit: number): number {
  if (!limit || limit <= 0) return 0;
  return Math.min(1, Math.max(0, used / limit));
}

/** ok below 80%, warn from 80%, full at the limit. */
export function usageLevel(used: number, limit: number): 'ok' | 'warn' | 'full' {
  if (limit > 0 && used >= limit) return 'full';
  return usageShare(used, limit) >= PLAN_WARN_SHARE ? 'warn' : 'ok';
}

const WARNING_LABELS: Record<PlanUsage['warnings'][number], string> = {
  users: 'сотрудники',
  channels: 'каналы',
  aiReplies: 'AI-ответы',
};

export const AI_LIMIT_TEXT =
  'Лимит AI-ответов на месяц исчерпан: AI готовит черновики, операторы отправляют';

/** One line for the plan banner; null when nothing needs attention. */
export function planWarningText(usage: PlanUsage): string | null {
  if (usage.aiLimitReached) return AI_LIMIT_TEXT;
  if (usage.warnings.length === 0) return null;
  const parts = usage.warnings.map((w) => WARNING_LABELS[w]);
  return `Тариф «${usage.planName}» почти исчерпан: ${parts.join(', ')}. Лимиты на странице «Команда».`;
}

/** Roles the caller may give to others: the owner any, an admin only operators. */
export function assignableRoles(callerRole: UserRole): UserRole[] {
  if (callerRole === 'owner') return ['owner', 'admin', 'operator'];
  if (callerRole === 'admin') return ['operator'];
  return [];
}

/** Whether the caller may change the role of, or remove, this member (never themselves). */
export function canManageMember(
  caller: { id: string; role: UserRole },
  target: Pick<TeamMember, 'id' | 'role'>,
): boolean {
  if (caller.id === target.id) return false;
  if (caller.role === 'owner') return true;
  if (caller.role === 'admin') return target.role === 'operator';
  return false;
}

/** Anyone may pause their own assignment; owners and admins for those they manage. */
export function canToggleAvailability(
  caller: { id: string; role: UserRole },
  target: Pick<TeamMember, 'id' | 'role'>,
): boolean {
  return caller.id === target.id || canManageMember(caller, target);
}
