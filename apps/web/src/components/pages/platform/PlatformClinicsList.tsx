'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_CLINIC_TIMEZONE, type AgentNumberStatus } from '@vaidya/shared';
import { PageHeader } from '@/components/layout/PageHeader';
import { ErrorState, LoadingState } from '@/components/ui/StateViews';
import { useIsPlatformAdmin } from '@/hooks/useActiveClinicId';
import { ApiRequestError, isAbortError } from '@/lib/api/client';
import { formatClinicDateTime } from '@/lib/clinic-time';
import {
  activatePlatformClinic,
  assignClinicAgentNumber,
  fetchPlatformClinics,
  fetchPlatformOnboarding,
  suspendPlatformClinic,
  type PlatformClinicRow,
} from '@/lib/api/platform';

import type { Clinic, OnboardingChecklist } from './types';

function mapClinic(row: PlatformClinicRow): Clinic {
  return {
    id: row.id,
    name: row.name,
    phone: '',
    address: '',
    city: '',
    state: '',
    country: 'India',
    timezone: row.timezone ?? DEFAULT_CLINIC_TIMEZONE,
    fallbackPhone: '',
    defaultLanguage: 'ta_tanglish',
    plan: 'pilot',
    status: row.active ? 'active' : 'suspended',
    onboardingStatus:
      row.onboarding_status === 'ready_for_agent' ? 'complete' : 'in_progress',
    agentEnabled: false,
    createdAt: new Date().toISOString(),
    deletedAt: row.deleted_at ?? null,
    adminName: '',
    adminPhone: '',
    adminEmail: '',
  };
}

function AgentNumberAssignment({
  clinicId,
  initial,
}: {
  clinicId: string;
  initial: Partial<AgentNumberStatus>;
}) {
  const [assigned, setAssigned] = useState(initial.agent_phone_number ?? null);
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saveRef = useRef(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saveRef.current || !phone.trim()) return;
    saveRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const result = await assignClinicAgentNumber(clinicId, phone.trim());
      setAssigned(result.agent_phone_number);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not assign the number.');
    } finally {
      saveRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="mb-4 rounded-xl border border-slate-200 p-3">
      {assigned ? (
        <p className="text-sm font-semibold text-slate-900">Agent number {assigned}</p>
      ) : (
        <form onSubmit={(event) => void handleSubmit(event)}>
          <label htmlFor="assigned-agent-number" className="block text-sm font-bold text-slate-900">
            Agent number
          </label>
          {initial.agent_number_requested_at && (
            <p className="mt-1 text-xs text-slate-500">Requested by the clinic</p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              id="assigned-agent-number"
              type="tel"
              required
              maxLength={16}
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="+91XXXXXXXXXX"
              disabled={saving}
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={saving || !phone.trim()}
              className="rounded-lg bg-brand-700 px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
            >
              {saving ? 'Assigning…' : 'Assign number'}
            </button>
          </div>
          {error && (
            <p role="alert" className="mt-2 text-sm text-red-700">
              {error}
            </p>
          )}
        </form>
      )}
    </div>
  );
}

export function PlatformClinicsList() {
  const isPlatformAdmin = useIsPlatformAdmin();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [selectedClinic, setSelectedClinic] = useState<Clinic | null>(null);
  const [checklist, setChecklist] = useState<OnboardingChecklist | null>(null);
  const [agentNumber, setAgentNumber] = useState<Partial<AgentNumberStatus> | null>(null);
  const [isOnboardingDetailOpen, setIsOnboardingDetailOpen] = useState(false);
  const mountedRef = useRef(false);
  const clinicsLoadControllerRef = useRef<AbortController | null>(null);
  const clinicsLoadSequenceRef = useRef(0);
  const onboardingLoadControllerRef = useRef<AbortController | null>(null);
  const onboardingLoadSequenceRef = useRef(0);

  const loadClinics = useCallback(async () => {
    if (!mountedRef.current) {
      return;
    }

    clinicsLoadControllerRef.current?.abort();
    clinicsLoadControllerRef.current = null;
    const sequence = ++clinicsLoadSequenceRef.current;

    if (!isPlatformAdmin) {
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    clinicsLoadControllerRef.current = controller;
    const isCurrentLoad = () =>
      mountedRef.current &&
      !controller.signal.aborted &&
      clinicsLoadSequenceRef.current === sequence;

    setLoading(true);
    setError(null);
    try {
      const rows = await fetchPlatformClinics(controller.signal);
      if (!isCurrentLoad()) {
        return;
      }
      setClinics(rows.map(mapClinic));
    } catch (err) {
      if (!isCurrentLoad() || isAbortError(err)) {
        return;
      }
      setError(
        err instanceof ApiRequestError ? err.apiError.message : 'Failed to load platform clinics.',
      );
    } finally {
      if (isCurrentLoad()) {
        setLoading(false);
        clinicsLoadControllerRef.current = null;
      }
    }
  }, [isPlatformAdmin]);

  useEffect(() => {
    mountedRef.current = true;
    void loadClinics();
    return () => {
      mountedRef.current = false;
      clinicsLoadSequenceRef.current += 1;
      onboardingLoadSequenceRef.current += 1;
      clinicsLoadControllerRef.current?.abort();
      onboardingLoadControllerRef.current?.abort();
      clinicsLoadControllerRef.current = null;
      onboardingLoadControllerRef.current = null;
    };
  }, [loadClinics]);

  if (!isPlatformAdmin) {
    return (
      <>
        <PageHeader
          title="Platform clinics"
          description="Internal platform admin onboarding screens."
        />
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-sm text-slate-500">Access denied. Platform admin only.</p>
        </div>
      </>
    );
  }

  if (loading) {
    return (
      <>
        <PageHeader title="Platform clinics" description="Internal platform admin onboarding screens." />
        <LoadingState title="Loading clinics" description="Fetching clinics from the platform API." />
      </>
    );
  }

  if (error) {
    return (
      <>
        <PageHeader title="Platform clinics" description="Internal platform admin onboarding screens." />
        <ErrorState title="Could not load clinics" description={error}>
          <button
            type="button"
            onClick={() => void loadClinics()}
            className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white"
          >
            Retry
          </button>
        </ErrorState>
      </>
    );
  }

  const handleToggleStatus = async (clinicId: string, active: boolean) => {
    if (active) {
      await suspendPlatformClinic(clinicId);
    } else {
      await activatePlatformClinic(clinicId);
    }
    await loadClinics();
  };

  const handleViewOnboarding = async (clinic: Clinic) => {
    if (!mountedRef.current) {
      return;
    }

    onboardingLoadControllerRef.current?.abort();
    const controller = new AbortController();
    onboardingLoadControllerRef.current = controller;
    const sequence = ++onboardingLoadSequenceRef.current;
    const isCurrentLoad = () =>
      mountedRef.current &&
      !controller.signal.aborted &&
      onboardingLoadSequenceRef.current === sequence;

    setSelectedClinic(clinic);
    try {
      const onboarding = await fetchPlatformOnboarding(clinic.id, controller.signal);
      if (!isCurrentLoad()) {
        return;
      }
      const raw = onboarding.checklist ?? {};
      setAgentNumber(onboarding.settings);
      setChecklist({
        clinicDetails: Boolean(raw.clinic_details_done),
        adminUser: Boolean(raw.admin_user_done),
        clinicHours: Boolean(raw.clinic_hours_done),
        doctors: Boolean(raw.doctors_done),
        services: Boolean(raw.services_done),
        doctorServiceMapping: Boolean(raw.doctor_service_mapping_done),
        schedules: Boolean(raw.doctor_schedules_done),
        bookingRules: Boolean(raw.booking_rules_done),
        knowledgeBase: Boolean(raw.knowledge_base_done),
        telephonySetup: Boolean(raw.telephony_setup_done),
        testConversation: Boolean(raw.test_conversation_done),
        readyForAgent: Boolean(raw.ready_for_agent),
      });
      setIsOnboardingDetailOpen(true);
    } catch (err) {
      if (!isCurrentLoad() || isAbortError(err)) {
        return;
      }
      throw err;
    } finally {
      if (isCurrentLoad()) {
        onboardingLoadControllerRef.current = null;
      }
    }
  };

  return (
    <>
      <PageHeader
        title="Platform clinics"
        description="Internal platform admin onboarding screens."
      />

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-200">
                <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
                  Clinic name
                </th>
                <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
                  Onboarding
                </th>
                <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
                  Status
                </th>
                <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {clinics.map((clinic) => (
                <tr key={clinic.id} className="border-b border-slate-100 hover:bg-slate-50">
                  <td className="px-4 py-3 text-sm font-semibold text-slate-900">{clinic.name}</td>
                  <td className="px-4 py-3 text-sm text-slate-700">
                    {clinic.deletedAt ? 'Archived' : clinic.onboardingStatus}
                  </td>
                  <td className="px-4 py-3 text-sm text-slate-700">
                    {clinic.deletedAt ? (
                      <>
                        Deleted{' '}
                        <time dateTime={clinic.deletedAt}>
                          {formatClinicDateTime(clinic.deletedAt, clinic.timezone, {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </time>
                      </>
                    ) : (
                      clinic.status
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {!clinic.deletedAt && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void handleViewOnboarding(clinic)}
                          className="rounded-lg border border-blue-300 bg-blue-50 px-2 py-1 text-xs font-bold text-blue-700"
                        >
                          Onboarding
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleStatus(clinic.id, clinic.status === 'active')}
                          className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-bold text-amber-700"
                        >
                          {clinic.status === 'active' ? 'Suspend' : 'Activate'}
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {clinics.length === 0 ? (
            <p className="p-4 text-sm text-slate-500">No clinics found.</p>
          ) : null}
        </div>
      </div>

      {isOnboardingDetailOpen && selectedClinic && checklist ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="mb-4 text-lg font-bold">Onboarding: {selectedClinic.name}</h3>
            {agentNumber && <AgentNumberAssignment key={selectedClinic.id} clinicId={selectedClinic.id} initial={agentNumber} />}
            <ul className="space-y-2 text-sm">
              {Object.entries(checklist).map(([key, done]) => (
                <li key={key} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2">
                  <span>{key}</span>
                  <span>{done ? '✓' : '○'}</span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setIsOnboardingDetailOpen(false)}
              className="mt-4 rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white"
            >
              Close
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
