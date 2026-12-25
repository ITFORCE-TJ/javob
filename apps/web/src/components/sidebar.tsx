'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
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

export function Sidebar() {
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
    </aside>
  );
}
