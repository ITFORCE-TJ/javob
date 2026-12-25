import { type MeResponse, type PlanUsage } from '@javob/shared';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { Notifier } from '@/components/notifier';
import { PlanBanner } from '@/components/plan-banner';
import { Sidebar } from '@/components/sidebar';
import { ToastProvider } from '@/components/toast';
import { ApiError } from '@/lib/api';
import { getMe } from '@/lib/me';
import { RealtimeProvider } from '@/lib/realtime';
import { serverApi } from '@/lib/session';

/** Plan usage for the banner; owners and admins only, and nothing when the request fails. */
async function loadUsage(me: MeResponse): Promise<PlanUsage | null> {
  if (me.user.role === 'operator') return null;
  return serverApi<PlanUsage>('/company/usage').catch(() => null);
}

/** Signed-in shell: dark sidebar plus content area. proxy.ts already refreshed the session. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  let me: MeResponse;
  try {
    me = await getMe();
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      redirect('/login');
    }
    throw error;
  }
  const usage = await loadUsage(me);
  return (
    <RealtimeProvider>
      <ToastProvider>
        <Notifier myUserId={me.user.id} />
        <div className="flex min-h-screen flex-wrap bg-bg text-text">
          <Sidebar account={me} />
          <main className="min-w-0 flex-[999_1_560px] px-4 pb-10 pt-[26px] sm:px-8">
            <div className="mx-auto flex max-w-[1480px] flex-col gap-[22px]">
              <PlanBanner usage={usage} />
              {children}
            </div>
          </main>
        </div>
      </ToastProvider>
    </RealtimeProvider>
  );
}
