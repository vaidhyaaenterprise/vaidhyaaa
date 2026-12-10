'use client';

import { useRouter } from 'next/navigation';
import { useRef } from 'react';

import { useAuth } from '@/components/auth/AuthProvider';
import { clearDevAuthProfile, getAuthSessionVersion } from '@/lib/dev-auth/storage';
import { recordAdminPortalEvent } from '@/lib/api/clinic-activity';

export function DevAuthSwitcher() {
  const router = useRouter();
  const { refresh, clinicRole } = useAuth();
  const loggingOut = useRef(false);

  async function logout() {
    if (loggingOut.current) return;
    loggingOut.current = true;
    const sessionVersion = getAuthSessionVersion();
    try {
      if (clinicRole?.active && clinicRole.role === 'clinic_admin') {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 1500);
        try {
          await recordAdminPortalEvent(
            clinicRole.clinic_id,
            { event: 'portal_signed_out' },
            controller.signal,
          );
        } catch {
          // Sign-out stays available if activity tracking cannot be reached.
        } finally {
          clearTimeout(timeout);
        }
      }
      if (getAuthSessionVersion() !== sessionVersion) return;
      clearDevAuthProfile();
      await refresh();
      router.push('/login');
    } finally {
      loggingOut.current = false;
    }
  }

  return (
    <button
      type="button"
      onClick={logout}
      className="mt-3 inline-flex w-full items-center justify-center rounded-xl border border-red-300/25 bg-red-500/10 px-4 py-2 text-sm font-bold text-red-200 transition-colors hover:bg-red-500/20 max-lg:border-red-200 max-lg:bg-red-50 max-lg:text-red-600 max-lg:hover:bg-red-100"
    >
      Sign out
    </button>
  );
}
