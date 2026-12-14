'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';

import { DevAuthSwitcher } from '@/components/auth/DevAuthSwitcher';
import { useAuth } from '@/components/auth/AuthProvider';
import { VaidhyaaMark } from '@/components/brand/VaidhyaaMark';
import { ClinicSwitcher } from '@/components/layout/ClinicSwitcher';
import { SidebarNav } from '@/components/layout/SidebarNav';

type AppShellProps = {
  children: ReactNode;
};

export function AppShell({ children }: AppShellProps) {
  const { me } = useAuth();
  const signedInName = me?.user.name ?? 'Signed-in user';
  const pathname = usePathname();
  const mobileMenu = useRef<HTMLDetailsElement>(null);

  function closeMobileMenu() {
    if (mobileMenu.current) mobileMenu.current.open = false;
  }

  useEffect(closeMobileMenu, [pathname]);

  return (
    <div className="flex min-h-screen w-full max-w-full flex-col lg:grid lg:grid-cols-[280px_minmax(0,1fr)]">
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:overflow-y-auto lg:bg-sidebar lg:px-[22px] lg:py-[22px] lg:text-slate-200">
        <div className="mb-6">
          <WorkspaceBrand />
        </div>

        <ClinicSwitcher />

        <div className="mt-4 flex-1">
          <SidebarNav />
        </div>

        <SignedInCard name={signedInName} />
      </aside>

      <header className="bg-sidebar px-4 py-3 text-white lg:hidden">
        <details ref={mobileMenu} className="group relative">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-300 [&::-webkit-details-marker]:hidden">
            <WorkspaceBrand />
            <span className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/25 px-3 text-sm font-bold">
              Menu{' '}
              <span aria-hidden="true" className="group-open:rotate-180">
                ▾
              </span>
            </span>
          </summary>
          <div className="mt-3 space-y-3 border-t border-white/10 pt-3">
            <ClinicSwitcher />
            <SidebarNav onNavigate={closeMobileMenu} />
          </div>
        </details>
      </header>

      <main className="portal-main min-w-0 px-4 py-4 pb-10 sm:px-6 sm:py-6 sm:pb-12 lg:px-8">
        {children}
        <div className="mt-6 lg:hidden">
          <SignedInCard name={signedInName} />
        </div>
      </main>
    </div>
  );
}

function WorkspaceBrand() {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white">
        <VaidhyaaMark className="w-7 brightness-[1.06]" />
      </span>
      <span className="min-w-0">
        <span className="block text-[21px] font-bold text-white">Vaidhyaa</span>
        <span className="hidden text-[13px] text-slate-400 lg:block">AI voice receptionist</span>
      </span>
    </span>
  );
}

function SignedInCard({ name }: { name: string }) {
  return (
    <section
      aria-label="Signed-in account"
      className="mt-4 rounded-[18px] border border-white/10 bg-white/[0.06] p-3.5 max-lg:border-slate-200 max-lg:bg-white max-lg:shadow-sm"
    >
      <p className="text-xs font-bold uppercase tracking-wide text-slate-400 max-lg:text-slate-600">
        Signed in
      </p>
      <p className="mt-1 truncate text-sm font-bold text-white max-lg:text-slate-900">{name}</p>
      <DevAuthSwitcher />
    </section>
  );
}
