'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { useClinicProfile } from '@/components/clinic/ClinicProfileProvider';
import { useActiveClinicId } from '@/hooks/useActiveClinicId';
import {
  CLINIC_DOCTOR_DETAILS_UPDATED_EVENT,
  CLINIC_SETUP_UPDATED_EVENT,
} from '@/components/pages/clinic-setup/clinicSetupEvents';
import {
  fetchAllDoctorSchedules,
  fetchBookingRules,
  fetchClinicHours,
  fetchDoctors,
  fetchDoctorServices,
  fetchServices,
} from '@/lib/api/clinic-clinical';
import { completeClinicSetupGuide, fetchClinicSetupGuideStatus } from '@/lib/api/clinic-settings';
import {
  computeClinicSetupProgress,
  type ClinicSetupProgress,
  type ClinicSetupSnapshot,
} from '@/lib/clinic-setup-status';
import { getClinicDate } from '@/lib/home-dashboard';

type SetupStatus = 'idle' | 'loading' | 'ready' | 'error';
type Identity = { key: string };
type State = {
  identity: Identity | null;
  status: SetupStatus;
  data: ClinicSetupProgress | null;
  snapshot?: { data: ClinicSetupSnapshot; version: number };
  error: string | null;
};
const ERROR_MESSAGE = 'Could not check clinic setup. Please try again.';

export function useClinicSetupStatus(enabled = true): {
  status: SetupStatus;
  data: ClinicSetupProgress | null;
  snapshot?: ClinicSetupSnapshot | undefined;
  error: string | null;
  refresh: () => void;
} {
  const auth = useAuth();
  const clinicId = useActiveClinicId();
  const profile = useClinicProfile();
  const allowed =
    enabled &&
    auth.status === 'authenticated' &&
    auth.effectiveRole === 'admin' &&
    auth.clinicRole?.role === 'clinic_admin' &&
    auth.clinicRole.active &&
    auth.clinicRole.clinic_id === clinicId &&
    Boolean(clinicId);
  const profileCurrent = profile.clinicId === clinicId;
  let clinicDate: string | null = null;
  let dateError = false;
  if (allowed && profileCurrent && profile.status === 'ready') {
    try {
      if (!profile.profile?.timezone) throw new Error('Missing clinic timezone');
      clinicDate = getClinicDate(new Date(), profile.profile.timezone);
    } catch {
      dateError = true;
    }
  }
  const profileFailed = allowed && (profile.status === 'error' || dateError);
  const canLoad = allowed && Boolean(clinicDate);
  const key = JSON.stringify([
    allowed,
    clinicId,
    auth.me?.user.id,
    profileCurrent,
    profile.status,
    clinicDate,
  ]);
  const identityRef = useRef<Identity>({ key });
  if (identityRef.current.key !== key) identityRef.current = { key };
  const identity = identityRef.current;
  const [state, setState] = useState<State>({
    identity: null,
    status: 'idle',
    data: null,
    error: null,
  });
  const [version, setVersion] = useState(0);
  const refreshProfile = profile.refresh;
  const refresh = useCallback(() => {
    if (!allowed) return;
    if (!profileCurrent || profile.status !== 'ready' || !clinicDate) refreshProfile();
    setVersion((value) => value + 1);
  }, [allowed, profileCurrent, profile.status, clinicDate, refreshProfile]);

  useEffect(() => {
    if (!canLoad || !clinicId || !clinicDate) return;
    const controller = new AbortController();
    setState((current) => ({
      identity,
      status: 'loading',
      data: current.identity === identity ? current.data : null,
      error: null,
    }));
    void Promise.all([
      fetchDoctors(clinicId, controller.signal),
      fetchServices(clinicId, controller.signal),
      fetchDoctorServices(clinicId, controller.signal),
      fetchClinicHours(clinicId, controller.signal),
      fetchAllDoctorSchedules(clinicId, controller.signal),
      fetchBookingRules(clinicId, controller.signal),
      fetchClinicSetupGuideStatus(clinicId, controller.signal),
    ])
      .then(async ([doctors, services, mappings, hours, schedules, rules, setupGuide]) => {
        if (controller.signal.aborted || identityRef.current !== identity) return;
        const snapshot = { doctors, services, mappings, hours, schedules, rules };
        const data = computeClinicSetupProgress(snapshot, clinicDate, setupGuide);
        if (data.complete && !setupGuide.completed_once) {
          try {
            await completeClinicSetupGuide(clinicId);
          } catch {
            // Current setup remains usable. A later refresh will retry the durable,
            // idempotent milestone without turning a help preference into an outage.
          }
        }
        if (controller.signal.aborted || identityRef.current !== identity) return;
        setState({
          identity,
          status: 'ready',
          data,
          snapshot: { data: snapshot, version },
          error: null,
        });
      })
      .catch(() => {
        if (controller.signal.aborted || identityRef.current !== identity) return;
        setState((current) => ({
          identity,
          status: 'error',
          data: current.identity === identity ? current.data : null,
          error: ERROR_MESSAGE,
        }));
        controller.abort();
      });
    return () => controller.abort();
  }, [canLoad, clinicId, clinicDate, identity, version]);

  useEffect(() => {
    if (!allowed || !clinicId) return;
    const onUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ clinicId?: unknown }>).detail;
      if (detail?.clinicId === clinicId) refresh();
    };
    window.addEventListener(CLINIC_SETUP_UPDATED_EVENT, onUpdate);
    window.addEventListener(CLINIC_DOCTOR_DETAILS_UPDATED_EVENT, onUpdate);
    return () => {
      window.removeEventListener(CLINIC_SETUP_UPDATED_EVENT, onUpdate);
      window.removeEventListener(CLINIC_DOCTOR_DETAILS_UPDATED_EVENT, onUpdate);
    };
  }, [allowed, clinicId, refresh]);

  if (!allowed) return { status: 'idle', data: null, error: null, refresh };
  if (profileFailed) return { status: 'error', data: null, error: ERROR_MESSAGE, refresh };
  if (!canLoad || state.identity !== identity)
    return { status: 'loading', data: null, error: null, refresh };
  return {
    status: state.status,
    data: state.data,
    snapshot: state.snapshot?.version === version ? state.snapshot.data : undefined,
    error: state.error,
    refresh,
  };
}
