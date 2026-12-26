'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

import { useAuth } from '@/components/auth/AuthProvider';
import { getAuthSessionVersion, publishPortalSessionChange } from '@/lib/portal-session';
import { revokePortalSession } from '@/lib/api/auth';

export function DevAuthSwitcher() {
  const router = useRouter();
  const { refresh } = useAuth();
  const loggingOut = useRef(false);
  const [error, setError] = useState<string | null>(null);

  async function logout() {
    if (loggingOut.current) return;
    loggingOut.current = true;
    setError(null);
    const sessionVersion = getAuthSessionVersion();
    try {
      await revokePortalSession(AbortSignal.timeout(20_000));
      if (getAuthSessionVersion() !== sessionVersion) return;
      publishPortalSessionChange(null);
      await refresh();
      router.push('/login');
    } catch {
      if (getAuthSessionVersion() === sessionVersion) {
        setError('Could not sign out. Please try again.');
      }
    } finally {
      loggingOut.current = false;
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={logout}
        className="mt-3 inline-flex w-full items-center justify-center rounded-xl border border-red-300/25 bg-red-500/10 px-4 py-2 text-sm font-bold text-red-200 transition-colors hover:bg-red-500/20 max-lg:border-red-200 max-lg:bg-red-50 max-lg:text-red-700 max-lg:hover:bg-red-100"
      >
        Sign out
      </button>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-red-500">
          {error}
        </p>
      ) : null}
    </>
  );
}
