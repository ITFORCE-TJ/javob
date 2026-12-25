import { type UserRole } from '@javob/shared';

/**
 * Who may manage whom inside one company.
 * - owner: everyone; may give any role, including owner (co-owners).
 * - admin: operators only; may create operators.
 * - operator: nobody.
 * A company always keeps at least one owner (checked by the service with a count).
 */
export function assignableRoles(actor: UserRole): readonly UserRole[] {
  if (actor === 'owner') return ['owner', 'admin', 'operator'];
  if (actor === 'admin') return ['operator'];
  return [];
}

export function canManage(actor: UserRole, target: UserRole): boolean {
  if (actor === 'owner') return true;
  if (actor === 'admin') return target === 'operator';
  return false;
}
