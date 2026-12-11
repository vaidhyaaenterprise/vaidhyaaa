'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useActiveClinicId } from '@/hooks/useActiveClinicId';
import { ApiRequestError, isAbortError } from '@/lib/api/client';
import {
  fetchAppointmentNotificationSettings,
  updateAppointmentNotificationSettings,
  type AppointmentNotificationEvent,
  type AppointmentNotificationMatrix,
  type AppointmentNotificationSettings,
} from '@/lib/api/notification-preferences';

const notificationRows: Array<{
  event: AppointmentNotificationEvent;
  label: string;
  description: string;
}> = [
  {
    event: 'pending_appointment',
    label: 'Pending appointment',
    description: 'An appointment is waiting for confirmation.',
  },
  {
    event: 'confirmed_appointment',
    label: 'Confirmed appointment',
    description: 'An appointment is confirmed for the patient.',
  },
  {
    event: 'cancelled_appointment',
    label: 'Cancelled appointment',
    description: 'An appointment is cancelled.',
  },
  {
    event: 'missed_appointment_actions',
    label: 'Missed appointment actions',
    description: 'A required appointment action is overdue.',
  },
  {
    event: 'visited_appointment',
    label: 'Visited appointment',
    description: 'A patient is marked as visited.',
  },
  {
    event: 'reschedule_cancel_requests',
    label: 'Reschedule or cancel requests',
    description: 'A patient asks to reschedule or cancel an appointment.',
  },
];

const recipients = [
  { key: 'clinic_admin', label: 'Clinic admin', accessibleLabel: 'clinic admins' },
  { key: 'doctor', label: 'Doctor', accessibleLabel: 'doctors' },
] as const;

function matricesMatch(left: AppointmentNotificationMatrix, right: AppointmentNotificationMatrix) {
  return notificationRows.every(({ event }) =>
    recipients.every(({ key }) => left[event][key] === right[event][key]),
  );
}

function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof ApiRequestError ? cause.apiError.message : fallback;
}

export function NotificationSettings({ children }: { children?: ReactNode }) {
  const clinicId = useActiveClinicId();
  const activeClinicId = useRef(clinicId);
  const mounted = useRef(true);
  activeClinicId.current = clinicId;
  const [snapshot, setSnapshot] = useState<AppointmentNotificationSettings | null>(null);
  const [draft, setDraft] = useState<AppointmentNotificationMatrix | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setSnapshot(null);
    setDraft(null);
    setError(null);
    setSaved(false);
    setSaving(false);
    setLoading(Boolean(clinicId));
    if (clinicId) {
      const operationClinicId = clinicId;
      void fetchAppointmentNotificationSettings(operationClinicId, controller.signal)
        .then((value) => {
          if (controller.signal.aborted || activeClinicId.current !== operationClinicId) return;
          setSnapshot(value);
          setDraft(value.appointment_notifications);
        })
        .catch((cause: unknown) => {
          if (
            controller.signal.aborted ||
            activeClinicId.current !== operationClinicId ||
            isAbortError(cause)
          )
            return;
          setError(errorMessage(cause, 'Could not load appointment notification settings.'));
        })
        .finally(() => {
          if (!controller.signal.aborted && activeClinicId.current === operationClinicId)
            setLoading(false);
        });
    }
    return () => controller.abort();
  }, [clinicId, retry]);

  const dirty = useMemo(
    () => Boolean(draft && snapshot && !matricesMatch(draft, snapshot.appointment_notifications)),
    [draft, snapshot],
  );

  const toggle = (
    event: AppointmentNotificationEvent,
    recipient: keyof AppointmentNotificationMatrix[AppointmentNotificationEvent],
  ) => {
    setDraft((current) =>
      current
        ? {
            ...current,
            [event]: {
              ...current[event],
              [recipient]: !current[event][recipient],
            },
          }
        : current,
    );
    setSaved(false);
    setError(null);
  };

  const save = async () => {
    if (!clinicId || !draft || !dirty || saving) return;
    const operationClinicId = clinicId;
    const submitted = draft;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const value = await updateAppointmentNotificationSettings(operationClinicId, submitted);
      if (!mounted.current || activeClinicId.current !== operationClinicId) return;
      setSnapshot(value);
      setDraft(value.appointment_notifications);
      setSaved(true);
    } catch (cause) {
      if (mounted.current && activeClinicId.current === operationClinicId)
        setError(errorMessage(cause, 'Could not save appointment notification settings.'));
    } finally {
      if (mounted.current && activeClinicId.current === operationClinicId) setSaving(false);
    }
  };

  if (!clinicId) return null;
  return (
    <section
      className="notification-settings rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      aria-labelledby="notification-policy-heading"
    >
      <h3 id="notification-policy-heading" className="text-lg font-bold text-slate-900">
        Appointment WhatsApp notifications
      </h3>
      <p className="mt-2 text-sm text-slate-500">
        Choose which appointment updates are sent to clinic administrators and doctors. Changes
        apply to every active user in that role.
      </p>
      {children}
      {loading ? (
        <p className="mt-4 text-sm text-slate-500" role="status">
          Loading appointment notification settings…
        </p>
      ) : null}
      {draft ? (
        <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
          <table className="notification-table w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3">Appointment update</th>
                {recipients.map(({ key, label }) => (
                  <th key={key} scope="col" className="w-36 px-4 py-3 text-center">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {notificationRows.map(({ event, label, description }) => (
                <tr key={event} className="border-b border-slate-100 align-top last:border-0">
                  <th scope="row" className="px-4 py-4 font-semibold text-slate-800">
                    {label}
                    <span className="mt-1 block text-xs font-normal text-slate-500">
                      {description}
                    </span>
                  </th>
                  {recipients.map(({ key, accessibleLabel }) => {
                    const enabled = draft[event][key];
                    return (
                      <td key={key} className="px-4 py-4 text-center align-middle">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          aria-label={`${label} notifications for ${accessibleLabel}`}
                          disabled={saving}
                          onClick={() => toggle(event, key)}
                          className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 ${
                            enabled
                              ? 'border-brand-700 bg-brand-700'
                              : 'border-slate-300 bg-slate-200'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                              enabled ? 'translate-x-6' : 'translate-x-1'
                            }`}
                          />
                        </button>
                        <span className="mt-1 block text-xs font-semibold text-slate-500">
                          {enabled ? 'On' : 'Off'}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {error ? (
        <div className="mt-4">
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
          {!draft ? (
            <button
              type="button"
              onClick={() => setRetry((value) => value + 1)}
              className="mt-2 text-sm font-bold text-brand-700"
            >
              Retry notification settings
            </button>
          ) : null}
        </div>
      ) : null}
      {draft ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!dirty || saving}
            onClick={() => void save()}
            className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save notification settings'}
          </button>
          {saved ? (
            <p role="status" className="text-sm font-semibold text-brand-700">
              Appointment notification settings saved.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
