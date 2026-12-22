'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

import { useAuth } from '@/components/auth/AuthProvider';
import { RemovalConfirmation } from '@/components/ui/RemovalConfirmation';
import { deleteClinicAccount } from '@/lib/api/clinic-settings';
import { clearDevAuthProfile, getAuthSessionVersion } from '@/lib/dev-auth/storage';

export function ClinicAccountSettings({ clinicId }: { clinicId: string }) {
  const router = useRouter();
  const { refresh } = useAuth();
  const saving = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      clearDevAuthProfile();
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
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-bold text-slate-900">Clinic account</h2>
      <p className="mt-1 text-sm text-slate-600">
        Close this clinic account and revoke access for the clinic team.
      </p>
      <button
        type="button"
        className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700 hover:bg-red-100"
        onClick={() => {
          setError(null);
          setConfirming(true);
        }}
      >
        Delete account
      </button>
      {confirming && (
        <RemovalConfirmation
          title="Delete clinic account?"
          description="The voice agent will pause, clinic staff will lose access, and scheduling and notifications will stop. Vaidhyaa will retain the clinic records temporarily for permanent deletion by the platform team."
          label="Delete account"
          cancelLabel="Cancel"
          busyLabel="Deleting account…"
          busy={busy}
          error={error}
          onClose={() => setConfirming(false)}
          onConfirm={() => void removeAccount()}
        />
      )}
    </section>
  );
}
