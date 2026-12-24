'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { useAuth } from '@/components/auth/AuthProvider';
import { visibleNavItems } from '@/lib/navigation';

export function SidebarNav({ onNavigate }: { onNavigate?: () => void } = {}) {
  const pathname = usePathname();
  const { effectiveRole } = useAuth();
  const items = visibleNavItems(effectiveRole);

  return (
    <nav className="flex flex-col gap-1.5" aria-label="Main navigation">
      {items.map((item) => {
        const active = pathname === item.href;
        return (
          <Link
            key={item.id}
            href={item.href}
            {...(onNavigate && { onClick: onNavigate })}
            aria-current={active ? 'page' : undefined}
            className="portal-nav-link flex items-center justify-between rounded-[14px] px-3.5 py-3 text-sm font-bold text-slate-300 transition-colors hover:bg-[#14213a] hover:text-white"
          >
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
