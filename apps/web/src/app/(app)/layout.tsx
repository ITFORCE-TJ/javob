import type { ReactNode } from 'react';
import { Sidebar } from '@/components/sidebar';

/** Signed-in shell: dark sidebar plus content area. Week 1 adds the auth check here. */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-wrap bg-bg text-text">
      <Sidebar />
      <main className="min-w-0 flex-[999_1_560px] px-8 pb-10 pt-[26px]">
        <div className="mx-auto flex max-w-[1480px] flex-col gap-[22px]">{children}</div>
      </main>
    </div>
  );
}
