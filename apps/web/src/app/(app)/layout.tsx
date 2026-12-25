import { type MeResponse } from '@javob/shared';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { Sidebar } from '@/components/sidebar';
import { ApiError } from '@/lib/api';
import { serverApi } from '@/lib/session';

/** Signed-in shell: dark sidebar plus content area. proxy.ts already refreshed the session. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  let me: MeResponse;
  try {
    me = await serverApi<MeResponse>('/auth/me');
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      redirect('/login');
    }
    throw error;
  }
  return (
    <div className="flex min-h-screen flex-wrap bg-bg text-text">
      <Sidebar account={me} />
      <main className="min-w-0 flex-[999_1_560px] px-8 pb-10 pt-[26px]">
        <div className="mx-auto flex max-w-[1480px] flex-col gap-[22px]">{children}</div>
      </main>
    </div>
  );
}
