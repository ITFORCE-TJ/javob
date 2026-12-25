'use server';

import { type TeamMember, type TeamSettings, type UserRole } from '@javob/shared';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { type ActionResult, toResult } from '@/lib/action-result';
import { ACCESS_COOKIE, REFRESH_COOKIE, serverApi } from '@/lib/session';

/** Team management; the API checks every role rule again (admins manage operators only). */

const id = (value: string) => encodeURIComponent(value);

export interface NewMemberInput {
  name: string;
  email: string;
  role: UserRole;
  password: string;
}

export async function createMember(input: NewMemberInput): Promise<ActionResult<TeamMember>> {
  const result = await toResult(() =>
    serverApi<TeamMember>('/users', { method: 'POST', body: JSON.stringify(input) }),
  );
  if (result.ok) revalidatePath('/', 'layout');
  return result;
}

export interface MemberPatch {
  name?: string;
  role?: UserRole;
  password?: string;
  isAvailable?: boolean;
}

export async function updateMember(
  userId: string,
  patch: MemberPatch,
): Promise<ActionResult<TeamMember>> {
  return toResult(() =>
    serverApi<TeamMember>(`/users/${id(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  );
}

export async function removeMember(userId: string): Promise<ActionResult<null>> {
  const result = await toResult(async () => {
    await serverApi<void>(`/users/${id(userId)}`, { method: 'DELETE' });
    return null;
  });
  if (result.ok) revalidatePath('/', 'layout');
  return result;
}

export async function fetchMembers(): Promise<ActionResult<TeamMember[]>> {
  return toResult(() => serverApi<TeamMember[]>('/users'));
}

export async function saveTeamSettings(
  patch: Partial<TeamSettings>,
): Promise<ActionResult<TeamSettings>> {
  const result = await toResult(() =>
    serverApi<TeamSettings>('/company/team-settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  );
  if (result.ok) revalidatePath('/team');
  return result;
}

/** The owner deletes the company with all its data; the session ends with it. */
export async function deleteCompany(confirmSlug: string): Promise<ActionResult<null>> {
  const result = await toResult(async () => {
    await serverApi<void>('/company', { method: 'DELETE', body: JSON.stringify({ confirmSlug }) });
    return null;
  });
  if (result.ok) {
    const jar = await cookies();
    jar.delete(ACCESS_COOKIE);
    jar.delete(REFRESH_COOKIE);
  }
  return result;
}
