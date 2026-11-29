'use client';

import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { useActiveClinicId } from '@/hooks/useActiveClinicId';
import { ApiRequestError, isAbortError } from '@/lib/api/client';
import { VerifyWhatsAppPhone } from './VerifyWhatsAppPhone';
import {
  fetchPersonalNotificationPreferences,
  updatePersonalNotificationPreferences,
  type PersonalNotificationPreferences as Preferences,
} from '@/lib/api/notification-preferences';

export function PersonalNotificationPreferences() {
  const clinicId = useActiveClinicId();
  const { me } = useAuth();
  const scope = clinicId && me?.user.id ? `${clinicId}:${me.user.id}` : null;
  const currentScope = useRef(scope);
  const mounted = useRef(true);
  currentScope.current = scope;
  const [snapshot, setSnapshot] = useState<{ scope: string; value: Preferences } | null>(null);
  const [optIn, setOptIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [retry, setRetry] = useState(0);
  const preferences = snapshot?.scope === scope ? snapshot.value : null;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setSnapshot(null);
    setError(null);
    setSaved(false);
    setSaving(false);
    setOptIn(false);
    if (clinicId && scope) {
      void fetchPersonalNotificationPreferences(clinicId, controller.signal)
        .then((value) => {
          if (controller.signal.aborted || currentScope.current !== scope) return;
          setSnapshot({ scope, value });
          setOptIn(value.major_updates_opt_in);
        })
        .catch((cause: unknown) => {
          if (controller.signal.aborted || currentScope.current !== scope || isAbortError(cause))
            return;
          setError(
            cause instanceof ApiRequestError
              ? cause.apiError.message
              : 'Could not load your notification preferences.',
          );
        });
    }
    return () => controller.abort();
  }, [clinicId, scope, retry]);

  const save = async () => {
    if (!clinicId || !scope || !preferences || saving) return;
    const operationScope = scope;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const value = await updatePersonalNotificationPreferences(clinicId, optIn);
      if (!mounted.current || currentScope.current !== operationScope) return;
      setSnapshot({ scope: operationScope, value });
      setOptIn(value.major_updates_opt_in);
      setSaved(true);
    } catch (cause) {
      if (mounted.current && currentScope.current === operationScope)
        setError(
          cause instanceof ApiRequestError
            ? cause.apiError.message
            : 'Could not save your notification preferences.',
        );
    } finally {
      if (mounted.current && currentScope.current === operationScope) setSaving(false);
    }
  };

  if (!scope) return null;
  return (
    <section
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      aria-labelledby="personal-notifications-heading"
    >
      <h3 id="personal-notifications-heading" className="text-lg font-bold text-slate-900">
        Your WhatsApp app updates
      </h3>
      <p className="mt-2 text-sm text-slate-500">
        Choose whether to receive major app releases, new features, policy updates, maintenance and
        downtime notices. This choice applies to your account only.
      </p>
      {!preferences && !error ? (
        <p className="mt-4 text-sm text-slate-500" role="status">
          Loading your preferences…
        </p>
      ) : null}
      {preferences ? (
        <>
          <label className="mt-4 flex items-start gap-3 text-sm font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={optIn}
              disabled={saving || (!preferences.whatsapp_phone && !optIn)}
              onChange={(event) => {
                setOptIn(event.target.checked);
                setSaved(false);
              }}
              className="mt-0.5 h-4 w-4"
            />
            Send major app updates to my WhatsApp number
          </label>
          <p className="mt-2 text-xs text-slate-500">
            {preferences.whatsapp_phone
              ? `Account number: ${preferences.whatsapp_phone}`
              : 'Add and verify a WhatsApp number below before enabling updates.'}
          </p>
          <button
            type="button"
            disabled={saving || optIn === preferences.major_updates_opt_in}
            onClick={() => void save()}
            className="mt-4 rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save preference'}
          </button>
          <VerifyWhatsAppPhone
            key={scope}
            phone={preferences.whatsapp_phone}
            onVerified={(phone) => {
              setSnapshot({ scope, value: { ...preferences, whatsapp_phone: phone } });
            }}
          />
        </>
      ) : null}
      {error ? (
        <div className="mt-3">
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
          {!preferences ? (
            <button
              type="button"
              onClick={() => setRetry((value) => value + 1)}
              className="mt-2 text-sm font-bold text-teal-700"
            >
              Retry preferences
            </button>
          ) : null}
        </div>
      ) : null}
      {saved ? (
        <p role="status" className="mt-3 text-sm text-teal-700">
          Your preference was saved.
        </p>
      ) : null}
    </section>
  );
}
