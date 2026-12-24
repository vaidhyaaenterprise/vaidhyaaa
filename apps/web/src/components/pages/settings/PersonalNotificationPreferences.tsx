'use client';

import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { useActiveClinicId } from '@/hooks/useActiveClinicId';
import { ApiRequestError, isAbortError } from '@/lib/api/client';
import { VerifyWhatsAppPhone } from './VerifyWhatsAppPhone';
import { fetchPersonalNotificationPreferences } from '@/lib/api/notification-preferences';

export function PersonalNotificationPreferences({ embedded = false }: { embedded?: boolean }) {
  const clinicId = useActiveClinicId();
  const { me } = useAuth();
  const scope = clinicId && me?.user.id ? `${clinicId}:${me.user.id}` : null;
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const [snapshot, setSnapshot] = useState<{
    scope: string;
    phone: string | null;
    verified?: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const current = snapshot?.scope === scope ? snapshot : null;

  useEffect(() => {
    const controller = new AbortController();
    setSnapshot(null);
    setError(null);
    if (clinicId && scope) {
      void fetchPersonalNotificationPreferences(clinicId, controller.signal)
        .then((value) => {
          if (controller.signal.aborted || currentScope.current !== scope) return;
          setSnapshot({
            scope,
            phone: value.whatsapp_phone,
            ...(value.whatsapp_phone_verified !== undefined
              ? { verified: value.whatsapp_phone_verified }
              : {}),
          });
        })
        .catch((cause: unknown) => {
          if (controller.signal.aborted || currentScope.current !== scope || isAbortError(cause))
            return;
          setError(
            cause instanceof ApiRequestError
              ? cause.apiError.message
              : 'Could not load your notification number.',
          );
        });
    }
    return () => controller.abort();
  }, [clinicId, scope, retry]);

  if (!scope) return null;
  return (
    <div
      className={embedded ? 'mt-5' : 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm'}
    >
      {!embedded && (
        <>
          <h2 className="text-lg font-bold text-slate-900">WhatsApp notifications</h2>
          <p className="mb-4 mt-1 text-pretty text-sm text-slate-500">
            Manage the number used for your appointment notifications.
          </p>
        </>
      )}
      {!current && !error && (
        <p className="text-sm text-slate-500" role="status">
          Loading notification number…
        </p>
      )}
      {current && (
        <>
          {current.verified === false && (
            <p className="mb-2 text-sm text-slate-600">
              Verify your WhatsApp number to receive appointment notifications.
            </p>
          )}
          <VerifyWhatsAppPhone
            key={scope}
            phone={current.phone}
            onVerified={(phone) => {
              if (currentScope.current === scope) setSnapshot({ scope, phone, verified: true });
            }}
          />
        </>
      )}
      {error && (
        <div>
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
          <button
            type="button"
            onClick={() => setRetry((value) => value + 1)}
            className="mt-2 text-sm font-bold text-brand-700 hover:underline"
          >
            Retry number
          </button>
        </div>
      )}
    </div>
  );
}
