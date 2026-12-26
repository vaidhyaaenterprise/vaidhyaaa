'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { useAuth } from '@/components/auth/AuthProvider';
import { RemovalConfirmation } from '@/components/ui/RemovalConfirmation';
import { deleteClinicAccount } from '@/lib/api/clinic-settings';
import { getAuthSessionVersion, publishPortalSessionChange } from '@/lib/portal-session';

export function ClinicAccountSettings({ clinicId }: { clinicId: string }) {
  const router = useRouter();
  const { refresh } = useAuth();
  const actionsRef = useRef<HTMLDetailsElement>(null);
  const saving = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function dismissOutside(event: PointerEvent) {
      const actions = actionsRef.current;
      if (actions?.open && event.target instanceof Node && !actions.contains(event.target)) {
        actions.open = false;
      }
    }

    document.addEventListener('pointerdown', dismissOutside);
    return () => document.removeEventListener('pointerdown', dismissOutside);
  }, []);

  function closeActions() {
    const actions = actionsRef.current;
    if (!actions) return;
    actions.open = false;
    actions.querySelector('summary')?.focus();
  }

  async function removeAccount() {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(null);
    const sessionVersion = getAuthSessionVersion();
    try {
      await deleteClinicAccount(clinicId);
      setConfirming(false);
      if (sessionVersion !== getAuthSessionVersion()) return;
      publishPortalSessionChange(null);
      void refresh();
      router.replace('/login');
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : 'The clinic account could not be deleted.',
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <details
        ref={actionsRef}
        className="group relative"
        onBlur={(event) => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
            event.currentTarget.open = false;
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && event.currentTarget.open) {
            event.preventDefault();
            event.stopPropagation();
            closeActions();
          }
        }}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-bold text-slate-700 shadow-sm hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
          Account actions
          <span aria-hidden="true" className="text-slate-500 group-open:rotate-180">
            ▾
          </span>
        </summary>
        <div className="absolute inset-x-0 top-full z-20 mt-2 rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
          <button
            type="button"
            className="min-h-11 w-full rounded-lg px-3 text-left text-sm font-semibold text-red-700 hover:bg-red-50 focus-visible:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-red-600"
            onClick={() => {
              closeActions();
              setError(null);
              setConfirming(true);
            }}
          >
            Delete account
          </button>
        </div>
      </details>
      {confirming && (
        <RemovalConfirmation
          title="Delete clinic account?"
          description="You and your clinic team will permanently lose access to this account. The voice agent will pause, and scheduling and notifications will stop."
          label="Delete account"
          cancelLabel="Cancel"
          busyLabel="Deleting account…"
          busy={busy}
          error={error}
          onClose={() => setConfirming(false)}
          onConfirm={() => void removeAccount()}
        />
      )}
    </>
  );
}
