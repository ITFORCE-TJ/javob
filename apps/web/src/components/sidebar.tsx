'use client';

import { type MeResponse, type UserRole } from '@javob/shared';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { icons } from '@/components/icons';
import { Logo } from '@/components/logo';
import { cn } from '@/lib/cn';

type NavItem = { href: string; label: string; icon: ReactNode; ready: boolean };

// `ready: false` items are screens from the prototype that later weeks build.
const sections: { title: string; items: NavItem[] }[] = [
  {
    title: 'Работа',
    items: [
      { href: '/dashboard', label: 'Дашборд', icon: icons.dashboard, ready: false },
      { href: '/inbox', label: 'Inbox', icon: icons.inbox, ready: true },
    ],
  },
  {
    title: 'Настройка',
    items: [
      { href: '/channels', label: 'Каналы', icon: icons.channels, ready: true },
      { href: '/ai', label: 'AI и шаблоны', icon: icons.ai, ready: false },
      { href: '/knowledge', label: 'База знаний', icon: icons.knowledge, ready: false },
      { href: '/team', label: 'Команда', icon: icons.team, ready: false },
    ],
  },
  {
    title: 'Компания',
    items: [
      { href: '/analytics', label: 'Аналитика', icon: icons.analytics, ready: false },
      { href: '/billing', label: 'Тариф и оплата', icon: icons.billing, ready: false },
    ],
  },
];

const ROLE_LABELS: Record<UserRole, string> = {
  owner: 'Владелец',
  admin: 'Администратор',
  operator: 'Оператор',
};

export function Sidebar({ account }: { account: MeResponse }) {
  const pathname = usePathname();
  return (
    <aside className="flex flex-[1_1_248px] flex-col gap-[22px] bg-side px-3.5 py-[18px] text-side-text md:max-w-[272px]">
      <div className="flex items-center gap-2.5 px-1.5 py-0.5">
        <Logo />
        <span className="font-display text-lg font-bold text-white">Javob</span>
      </div>
      <nav aria-label="Разделы" className="flex flex-col gap-[18px]">
        {sections.map((section) => (
          <div key={section.title} className="flex flex-col gap-0.5">
            <div className="px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.07em] text-side-muted">
              {section.title}
            </div>
            {section.items.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              if (!item.ready) {
                return (
                  <span
                    key={item.href}
                    aria-disabled="true"
                    title="Появится на следующих этапах"
                    className="flex min-h-[38px] items-center gap-[11px] rounded-[9px] px-2.5 text-[13.5px] font-medium text-side-muted"
                  >
                    {item.icon}
                    {item.label}
                  </span>
                );
              }
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-h-[38px] items-center gap-[11px] rounded-[9px] px-2.5 text-[13.5px] font-medium',
                    active
                      ? 'bg-side-active text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]'
                      : 'hover:bg-side-hover hover:text-white',
                  )}
                >
                  {item.icon}
                  {item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <AccountBlock account={account} />
    </aside>
  );
}

function AccountBlock({ account }: { account: MeResponse }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function logout() {
    setPending(true);
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    router.replace('/login');
    router.refresh();
  }

  const initials = account.user.name
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="mt-auto flex flex-col gap-2.5 border-t border-white/10 px-1.5 pt-3.5">
      <div className="flex items-center gap-2.5">
        <span
          aria-hidden="true"
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-side-active text-[13px] font-semibold text-white"
        >
          {initials}
        </span>
        <div className="min-w-0">
          <div className="truncate text-[13.5px] font-medium text-white">{account.user.name}</div>
          <div className="truncate text-xs text-side-muted">
            {ROLE_LABELS[account.user.role]} · {account.tenant.name}
          </div>
        </div>
      </div>
      <button
        type="button"
        onClick={logout}
        disabled={pending}
        className="flex min-h-[38px] items-center rounded-[9px] px-2.5 text-left text-[13.5px] font-medium hover:bg-side-hover hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ai/40 disabled:opacity-60"
      >
        {pending ? 'Выходим…' : 'Выйти'}
      </button>
    </div>
  );
}
