'use client';

import { formatDoctorName } from '@/lib/doctor-name';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ClinicDailyVoiceUsageResponse } from '@vaidya/shared';
import { useAuth } from '@/components/auth/AuthProvider';
import { useClinicProfile } from '@/components/clinic/ClinicProfileProvider';
import { ClinicGettingStarted } from '@/components/clinic/ClinicGettingStarted';
import { AgentToggle } from '@/components/layout/AgentToggle';
import { PageHeader } from '@/components/layout/PageHeader';
import { VoiceMinutesBalance } from '@/components/pages/VoiceMinutesBalance';
import {
  ManualAppointmentModal,
  type ManualAppointmentData,
} from '@/components/pages/appointments/ManualAppointmentModal';
import { LoadingState } from '@/components/ui/StateViews';
import { useActiveClinicId } from '@/hooks/useActiveClinicId';
import { useClinicSetupStatus } from '@/hooks/useClinicSetupStatus';
import type { BookingRules, DashboardAppointment } from '@/components/pages/appointments/types';
import { mapDashboardAppointmentRow } from '@/lib/api/appointment-mappers';
import {
  cancelAppointment,
  confirmAppointment,
  createManualAppointment,
  fetchDashboardAppointments,
} from '@/lib/api/appointments';
import {
  completeCallbackRequest,
  fetchCallbackRequests,
  fetchDoctorServices,
  fetchDoctors,
  fetchServices,
  type CallbackRequestApiRow,
} from '@/lib/api/clinic-clinical';
import {
  fetchClinicSettings,
  subscribeClinicSettings,
  type ClinicSettingsResponse,
} from '@/lib/api/clinic-settings';
import { ApiRequestError, isAbortError } from '@/lib/api/client';
import { formatCalendarDate } from '@/lib/clinic-time';
import {
  filterAppointmentsBookedOnClinicDate,
  getClinicDate,
  groupHomeAppointments,
} from '@/lib/home-dashboard';
import { buildManualAppointmentPayload, DEFAULT_BOOKING_RULES } from '@/lib/manual-appointment';

type ManualReferenceStatus = 'idle' | 'loading' | 'ready' | 'error';

type ManualReferenceData = {
  doctors: Array<{ id: string; name: string }>;
  services: Array<{ id: string; name: string }>;
  doctorServiceMappings: Array<{ doctorId: string; serviceId: string }>;
};

type DashboardAppointmentSnapshot = {
  clinicId: string;
  clinicDate: string | null;
  hasAppointments: boolean;
  appointments: DashboardAppointment[];
};

function formatTime(isoTime: string): string {
  const [hours, minutes] = isoTime.split(':');
  const hour = Number(hours);
  if (Number.isNaN(hour)) {
    return isoTime;
  }
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour % 12 || 12;
  return `${displayHour}:${minutes} ${suffix}`;
}

function formatInstantTime(instant: string, timezone: string): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return new Intl.DateTimeFormat('en-IN', {
    timeZone: timezone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

function getInstantClinicDate(instant: string, timezone: string): string | null {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  try {
    return getClinicDate(date, timezone);
  } catch {
    return null;
  }
}

function callbackCallerLabel(callback: CallbackRequestApiRow): string {
  return callback.patient_name?.trim() || callback.patient_phone?.trim() || 'Unknown caller';
}

function appointmentStatusLabel(status: DashboardAppointment['status']): string {
  if (status === 'pending_confirmation') {
    return 'Pending';
  }
  if (status === 'visited') {
    return 'Visited';
  }
  return 'Confirmed';
}

type AppointmentActionCardProps = {
  appointment: DashboardAppointment;
  isUpdating?: boolean;
  onConfirm: (id: string) => Promise<void>;
  onCancel: (id: string) => Promise<void>;
};

function AppointmentActionCard({
  appointment,
  isUpdating = false,
  onConfirm,
  onCancel,
}: AppointmentActionCardProps) {
  return (
    <div className="border-t border-slate-200 py-3 first:border-t-0" aria-busy={isUpdating}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-slate-900">{appointment.patientName}</p>
          <p className="mt-0.5 text-xs text-slate-600">
            {formatDoctorName(appointment.doctorName)} ·{' '}
            <span className="font-semibold">{formatTime(appointment.appointmentTime)}</span>
            {appointment.appointmentDate ? ` · ${formatCalendarDate(appointment.appointmentDate)}` : ''}
          </p>
          <p className="mt-0.5 text-pretty text-xs text-slate-600">
            {appointment.serviceName}
            {appointment.reasonForVisit ? ` — ${appointment.reasonForVisit}` : ''}
          </p>
        </div>
        <span className="rounded-full border-2 border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-700">
          Pending
        </span>
      </div>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          aria-label={`Confirm appointment for ${appointment.patientName}`}
          disabled={isUpdating}
          onClick={() => void onConfirm(appointment.id)}
          className="rounded-xl border-2 border-green-300 bg-green-50 px-3 py-1.5 text-xs font-bold text-green-700 transition-colors hover:bg-green-100 disabled:cursor-wait disabled:opacity-60"
        >
          Confirm
        </button>
        <button
          type="button"
          aria-label={`Cancel appointment for ${appointment.patientName}`}
          disabled={isUpdating}
          onClick={() => void onCancel(appointment.id)}
          className="rounded-xl border-2 border-red-300 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 transition-colors hover:bg-red-100 disabled:cursor-wait disabled:opacity-60"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function MissedAppointmentListItem({ appointment }: { appointment: DashboardAppointment }) {
  return (
    <li className="flex flex-col gap-3 bg-rose-50/50 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <p className="text-sm font-bold text-slate-900">{appointment.patientName}</p>
        <p className="mt-0.5 text-xs text-slate-600">
          {formatDoctorName(appointment.doctorName)} ·{' '}
          <span className="font-semibold">{formatTime(appointment.appointmentTime)}</span>
          {appointment.appointmentDate ? ` · ${formatCalendarDate(appointment.appointmentDate)}` : ''}
        </p>
        <p className="mt-0.5 text-xs text-slate-500">
          {appointment.serviceName}
          {appointment.reasonForVisit ? ` — ${appointment.reasonForVisit}` : ''}
        </p>
      </div>
      <span className="shrink-0 self-start rounded-full border-2 border-rose-300 bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
        Missed confirmation
      </span>
    </li>
  );
}

function CallbackActionCard({
  callback,
  timezone,
  isUpdating,
  onComplete,
}: {
  callback: CallbackRequestApiRow;
  timezone: string;
  isUpdating: boolean;
  onComplete: (id: string) => Promise<void>;
}) {
  const caller = callbackCallerLabel(callback);
  const requestedTime = formatInstantTime(callback.created_at, timezone);

  return (
    <li
      className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start sm:justify-between"
      aria-busy={isUpdating}
    >
      <div className="min-w-0">
        <p className="break-words text-sm font-bold text-slate-900">{caller}</p>
        {callback.patient_phone ? (
          <a
            href={`tel:${callback.patient_phone}`}
            className="mt-0.5 block break-all text-xs font-semibold text-brand-700 hover:underline"
          >
            {callback.patient_phone}
          </a>
        ) : null}
        {callback.reason ? (
          <p className="mt-1 break-words text-xs text-slate-600">{callback.reason}</p>
        ) : null}
        {requestedTime ? (
          <p className="mt-1 text-xs text-slate-500">Requested at {requestedTime}</p>
        ) : null}
      </div>
      <button
        type="button"
        disabled={isUpdating}
        aria-label={`Action taken for callback from ${caller}`}
        onClick={() => void onComplete(callback.id)}
        className="shrink-0 self-start rounded-xl border-2 border-brand-300 bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-700 transition-colors hover:bg-brand-100 disabled:cursor-wait disabled:opacity-60"
      >
        {isUpdating ? 'Completing…' : 'Action taken'}
      </button>
    </li>
  );
}

function MissedCallbackListItem({
  callback,
  timezone,
}: {
  callback: CallbackRequestApiRow;
  timezone: string;
}) {
  const caller = callbackCallerLabel(callback);
  const requestedDate = getInstantClinicDate(callback.created_at, timezone);
  const requestedTime = formatInstantTime(callback.created_at, timezone);

  return (
    <li className="flex flex-col gap-3 bg-rose-50/50 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <p className="break-words text-sm font-bold text-slate-900">{caller}</p>
        {callback.patient_phone ? (
          <p className="mt-0.5 break-all text-xs text-slate-600">{callback.patient_phone}</p>
        ) : null}
        {callback.reason ? (
          <p className="mt-1 break-words text-xs text-slate-500">{callback.reason}</p>
        ) : null}
        {requestedDate && requestedTime ? (
          <p className="mt-1 text-xs text-slate-500">
            Requested {formatCalendarDate(requestedDate)} at {requestedTime}
          </p>
        ) : null}
      </div>
      <span className="shrink-0 self-start rounded-full border-2 border-rose-300 bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
        Missed callback
      </span>
    </li>
  );
}

function TodayBookingListItem({
  appointment,
  timezone,
}: {
  appointment: DashboardAppointment;
  timezone: string;
}) {
  const bookedTime = formatInstantTime(appointment.bookedAt, timezone);

  return (
    <li className="grid min-w-0 gap-2 px-3 py-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="break-words text-sm font-bold text-slate-900">{appointment.patientName}</p>
          <span className="rounded-full border border-brand-200 bg-brand-50 px-2 py-0.5 text-[11px] font-bold text-brand-700">
            {appointmentStatusLabel(appointment.status)}
          </span>
        </div>
        {appointment.patientPhone ? (
          <p className="mt-0.5 break-all text-xs text-slate-500">{appointment.patientPhone}</p>
        ) : null}
        <p className="mt-1 break-words text-xs text-slate-600">
          {formatDoctorName(appointment.doctorName)} · {appointment.serviceName}
        </p>
        <p className="mt-0.5 break-words text-xs text-slate-600">
          Appointment: {formatCalendarDate(appointment.appointmentDate)} at{' '}
          <span className="font-semibold">{formatTime(appointment.appointmentTime)}</span>
        </p>
        {appointment.reasonForVisit ? (
          <p className="mt-0.5 break-words text-xs text-slate-500">
            Reason: {appointment.reasonForVisit}
          </p>
        ) : null}
      </div>
      {bookedTime ? (
        <span className="text-xs font-semibold text-slate-500">
          Booked at {bookedTime}
        </span>
      ) : null}
    </li>
  );
}

export function HomePageContent() {
  const { me, effectiveRole, clinicRole } = useAuth();
  const clinicId = useActiveClinicId();
  const {
    clinicId: profileClinicId,
    profile: clinicProfile,
    status: clinicProfileStatus,
  } = useClinicProfile();
  const isAdmin = effectiveRole === 'admin';
  const currentDoctorId = clinicRole?.doctor_id ?? null;

  const [loading, setLoading] = useState(true);
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const manualBookingButtonRef = useRef<HTMLButtonElement>(null);
  const [bookingRules, setBookingRules] = useState<BookingRules>(DEFAULT_BOOKING_RULES);
  const [appointmentSnapshot, setAppointmentSnapshot] =
    useState<DashboardAppointmentSnapshot | null>(null);
  const [callbackRequests, setCallbackRequests] = useState<CallbackRequestApiRow[]>([]);
  const [doctorOptions, setDoctorOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [serviceOptions, setServiceOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [doctorServiceMappings, setDoctorServiceMappings] = useState<
    Array<{ doctorId: string; serviceId: string }>
  >([]);
  const [manualReferenceStatus, setManualReferenceStatus] = useState<ManualReferenceStatus>('idle');
  const [manualReferenceError, setManualReferenceError] = useState<string | null>(null);
  const [agentStatus, setAgentStatus] = useState('unknown');
  const [dashboardSettings, setDashboardSettings] = useState<ClinicSettingsResponse | null>(null);
  const [voiceUsage, setVoiceUsage] = useState<{
    clinicId: string;
    usage: ClinicDailyVoiceUsageResponse | null;
    reached: boolean | undefined;
  } | null>(null);
  const currentSettings = dashboardSettings?.clinic_id === clinicId ? dashboardSettings : null;
  const initialVoiceUsage = currentSettings?.agent_usage;
  const currentVoiceUsage = voiceUsage?.clinicId === clinicId ? voiceUsage : null;
  const agentLimitReached = currentVoiceUsage
    ? currentVoiceUsage.reached
    : initialVoiceUsage?.agent_limit_reached;
  const [now, setNow] = useState(() => new Date());
  const [actionError, setActionError] = useState<string | null>(null);
  const [updatingAppointmentIds, setUpdatingAppointmentIds] = useState<Set<string>>(
    () => new Set(),
  );
  const updatingAppointmentIdsRef = useRef(new Set<string>());
  const [updatingCallbackIds, setUpdatingCallbackIds] = useState<Set<string>>(() => new Set());
  const updatingCallbackIdsRef = useRef(new Set<string>());
  const dashboardLoadSequenceRef = useRef(0);
  const dashboardAbortControllerRef = useRef<AbortController | null>(null);
  const dashboardDateRefreshRef = useRef<string | null>(null);
  const manualReferenceLoadSequenceRef = useRef(0);
  const manualReferenceRequestRef = useRef<{
    clinicId: string;
    controller: AbortController;
  } | null>(null);
  const manualReferenceCacheRef = useRef(new Map<string, ManualReferenceData>());
  const activeClinicIdRef = useRef(clinicId);
  const agentSettingsRevisionRef = useRef(0);

  useEffect(() => {
    if (!isAdmin || !clinicId) return;
    return subscribeClinicSettings((changedClinicId, saved) => {
      if (isAdmin && changedClinicId === clinicId && activeClinicIdRef.current === clinicId) {
        agentSettingsRevisionRef.current += 1;
        setAgentStatus(saved.agent_enabled ? 'active' : 'inactive');
      }
    });
  }, [clinicId, isAdmin]);

  const todayCalls = (currentVoiceUsage ? currentVoiceUsage.usage : initialVoiceUsage)?.call_count;
  const emergencyAlerts = 0;

  const loadDashboard = useCallback(
    async (includeSettings = true, signal?: AbortSignal) => {
      const loadSequence = ++dashboardLoadSequenceRef.current;
      const agentRevision = agentSettingsRevisionRef.current;
      if (!clinicId) {
        setAppointmentSnapshot(null);
        setCallbackRequests([]);
        setIsManualModalOpen(false);
        setLoading(false);
        return;
      }

      if (includeSettings) {
        setLoading(true);
        setAgentStatus('unknown');
        setDashboardSettings(null);
        setVoiceUsage(null);
        setAppointmentSnapshot(null);
        setCallbackRequests([]);
      }
      setActionError(null);
      try {
        const settingsRequest =
          includeSettings && isAdmin
            ? fetchClinicSettings(clinicId, signal, true).catch((error: unknown) => {
                if (isAbortError(error)) {
                  throw error;
                }
                return null;
              })
            : Promise.resolve(null);
        const callbacksRequest = isAdmin
          ? fetchCallbackRequests(clinicId, 'pending', signal)
          : Promise.resolve([]);
        const [dashboardAppointments, callbacks, settings] = await Promise.all([
          fetchDashboardAppointments(clinicId, signal),
          callbacksRequest,
          settingsRequest,
        ]);

        if (loadSequence !== dashboardLoadSequenceRef.current) {
          return;
        }
        setAppointmentSnapshot({
          clinicId,
          clinicDate: dashboardAppointments.clinic_date,
          hasAppointments: dashboardAppointments.has_appointments,
          appointments: dashboardAppointments.appointments.map(mapDashboardAppointmentRow),
        });
        setCallbackRequests(callbacks);
        if (settings) {
          setDashboardSettings(settings);
          if (agentRevision === agentSettingsRevisionRef.current) {
            setAgentStatus(settings.agent_enabled ? 'active' : 'inactive');
          }
          setBookingRules({
            ...DEFAULT_BOOKING_RULES,
            allowDoctorServiceEdit: settings.allow_doctor_service_edit,
          });
        }
      } catch (err) {
        if (!isAbortError(err) && loadSequence === dashboardLoadSequenceRef.current) {
          setActionError(
            err instanceof ApiRequestError
              ? err.apiError.message
              : 'Failed to load dashboard data.',
          );
        }
      } finally {
        if (loadSequence === dashboardLoadSequenceRef.current) {
          setLoading(false);
        }
      }
    },
    [clinicId, isAdmin],
  );

  const loadManualReferenceData = useCallback(
    async (force = false) => {
      if (!clinicId || !isAdmin) {
        return;
      }

      const cached = force ? null : manualReferenceCacheRef.current.get(clinicId);
      if (cached) {
        setDoctorOptions(cached.doctors);
        setServiceOptions(cached.services);
        setDoctorServiceMappings(cached.doctorServiceMappings);
        setManualReferenceStatus('ready');
        setManualReferenceError(null);
        return;
      }

      if (!force && manualReferenceRequestRef.current?.clinicId === clinicId) {
        return;
      }

      manualReferenceRequestRef.current?.controller.abort();
      const controller = new AbortController();
      const loadSequence = ++manualReferenceLoadSequenceRef.current;
      const targetClinicId = clinicId;
      manualReferenceRequestRef.current = { clinicId: targetClinicId, controller };
      setManualReferenceStatus('loading');
      setManualReferenceError(null);

      try {
        const [doctorRows, serviceRows, mappingRows] = await Promise.all([
          fetchDoctors(targetClinicId, controller.signal, 'manual-booking'),
          fetchServices(targetClinicId, controller.signal),
          fetchDoctorServices(targetClinicId, controller.signal),
        ]);
        if (
          controller.signal.aborted ||
          loadSequence !== manualReferenceLoadSequenceRef.current ||
          activeClinicIdRef.current !== targetClinicId
        ) {
          return;
        }

        const referenceData: ManualReferenceData = {
          doctors: doctorRows.map((doctor) => ({ id: doctor.id, name: doctor.name })),
          services: serviceRows.map((service) => ({
            id: service.id,
            name: service.service_name,
          })),
          doctorServiceMappings: mappingRows
            .filter((mapping) => mapping.active)
            .map((mapping) => ({
              doctorId: mapping.doctor_id,
              serviceId: mapping.clinic_service_id,
            })),
        };
        manualReferenceCacheRef.current.set(targetClinicId, referenceData);
        setDoctorOptions(referenceData.doctors);
        setServiceOptions(referenceData.services);
        setDoctorServiceMappings(referenceData.doctorServiceMappings);
        setManualReferenceStatus('ready');
      } catch (error) {
        if (
          isAbortError(error) ||
          loadSequence !== manualReferenceLoadSequenceRef.current ||
          activeClinicIdRef.current !== targetClinicId
        ) {
          return;
        }
        setManualReferenceStatus('error');
        setManualReferenceError(
          error instanceof ApiRequestError
            ? error.apiError.message
            : 'Could not load doctors and services. Please try again.',
        );
      } finally {
        if (manualReferenceRequestRef.current?.controller === controller) {
          manualReferenceRequestRef.current = null;
        }
      }
    },
    [clinicId, isAdmin],
  );

  const openManualBooking = () => {
    setIsManualModalOpen(true);
    void loadManualReferenceData();
  };

  useEffect(() => {
    activeClinicIdRef.current = clinicId;
    setIsManualModalOpen(false);
    setCallbackRequests([]);
    updatingCallbackIdsRef.current.clear();
    setUpdatingCallbackIds(new Set());
    manualReferenceRequestRef.current?.controller.abort();
    manualReferenceRequestRef.current = null;
    manualReferenceLoadSequenceRef.current += 1;
    setDoctorOptions([]);
    setServiceOptions([]);
    setDoctorServiceMappings([]);
    setManualReferenceStatus('idle');
    setManualReferenceError(null);
  }, [clinicId]);

  useEffect(() => {
    dashboardAbortControllerRef.current?.abort();
    const controller = new AbortController();
    dashboardAbortControllerRef.current = controller;
    void loadDashboard(true, controller.signal);

    return () => {
      controller.abort();
      dashboardLoadSequenceRef.current += 1;
      if (dashboardAbortControllerRef.current === controller) {
        dashboardAbortControllerRef.current = null;
      }
    };
  }, [loadDashboard]);

  useEffect(
    () => () => {
      activeClinicIdRef.current = null;
      manualReferenceRequestRef.current?.controller.abort();
      manualReferenceRequestRef.current = null;
      manualReferenceLoadSequenceRef.current += 1;
    },
    [],
  );

  useEffect(() => {
    const intervalId = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(intervalId);
  }, []);

  const clinicDate = useMemo(() => {
    if (
      !clinicId ||
      profileClinicId !== clinicId ||
      clinicProfileStatus !== 'ready' ||
      !clinicProfile?.timezone
    ) {
      return null;
    }
    try {
      return getClinicDate(now, clinicProfile.timezone);
    } catch {
      return null;
    }
  }, [clinicId, clinicProfile, clinicProfileStatus, now, profileClinicId]);

  const dashboardAppointments =
    appointmentSnapshot?.clinicId === clinicId ? appointmentSnapshot : null;
  const dashboardDate = dashboardAppointments?.clinicDate;

  useEffect(() => {
    if (!clinicId || !clinicDate || !dashboardDate) return;
    if (clinicDate === dashboardDate) {
      dashboardDateRefreshRef.current = null;
      return;
    }
    // Refresh once for a new clinic day, even if the browser and server clocks differ.
    const key = `${clinicId}:${clinicDate}`;
    if (dashboardDateRefreshRef.current === key) return;
    dashboardDateRefreshRef.current = key;
    void loadDashboard(false, dashboardAbortControllerRef.current?.signal);
  }, [clinicId, clinicDate, dashboardDate, loadDashboard]);

  const clinicProfileError =
    Boolean(clinicId) &&
    (clinicProfileStatus === 'error' ||
      (clinicProfileStatus === 'ready' && profileClinicId === clinicId && !clinicDate));
  const dashboardLoading =
    loading ||
    (Boolean(clinicId) &&
      (profileClinicId !== clinicId ||
        clinicProfileStatus === 'idle' ||
        clinicProfileStatus === 'loading'));

  const setupCompleted = currentSettings?.setup_completed_once === true;
  const canCheckSetup = isAdmin && Boolean(clinicId) && !dashboardLoading && !setupCompleted;
  const checkInitialSetup =
    canCheckSetup &&
    !actionError &&
    !clinicProfileError &&
    dashboardAppointments?.hasAppointments === false &&
    callbackRequests.length === 0;
  const setup = useClinicSetupStatus(
    canCheckSetup && (checkInitialSetup || agentStatus !== 'active'),
  );

  const roleScopedAppointments = useMemo(() => {
    const appointments = dashboardAppointments?.appointments ?? [];
    return isAdmin
      ? appointments
      : appointments.filter((appointment) => appointment.doctorId === currentDoctorId);
  }, [dashboardAppointments, currentDoctorId, isAdmin]);
  const groupedAppointments = useMemo(
    () =>
      clinicDate
        ? groupHomeAppointments(roleScopedAppointments, clinicDate)
        : { todayPending: [], missedPending: [], todayAppointments: [] },
    [clinicDate, roleScopedAppointments],
  );

  const visibleTodayPending = groupedAppointments.todayPending;
  const visibleMissedPending = groupedAppointments.missedPending;
  const visibleTodayAppointments = groupedAppointments.todayAppointments;
  const visibleTodayBookings = useMemo(
    () =>
      clinicDate && clinicProfile?.timezone
        ? filterAppointmentsBookedOnClinicDate(
            roleScopedAppointments,
            clinicDate,
            clinicProfile.timezone,
          )
        : [],
    [clinicDate, clinicProfile?.timezone, roleScopedAppointments],
  );
  const actionableTodayPending = isAdmin ? visibleTodayPending : [];
  const groupedCallbacks = useMemo(() => {
    const today: CallbackRequestApiRow[] = [];
    const missed: CallbackRequestApiRow[] = [];
    const timezone = clinicProfile?.timezone;
    if (!isAdmin || !clinicDate || !timezone) {
      return { today, missed };
    }

    for (const callback of callbackRequests) {
      if (callback.status !== 'pending') continue;
      const callbackDate = getInstantClinicDate(callback.created_at, timezone);
      if (callbackDate === clinicDate) {
        today.push(callback);
      } else if (callbackDate && callbackDate < clinicDate) {
        missed.push(callback);
      }
    }
    return { today, missed };
  }, [callbackRequests, clinicDate, clinicProfile?.timezone, isAdmin]);

  const runAppointmentAction = async (
    id: string,
    action: (targetClinicId: string, appointmentId: string) => Promise<unknown>,
    failureMessage: string,
  ) => {
    if (!clinicId || updatingAppointmentIdsRef.current.has(id)) {
      return;
    }

    const targetClinicId = clinicId;
    updatingAppointmentIdsRef.current.add(id);
    setUpdatingAppointmentIds(new Set(updatingAppointmentIdsRef.current));
    setActionError(null);
    try {
      await action(targetClinicId, id);
      if (activeClinicIdRef.current === targetClinicId) {
        await loadDashboard(false, dashboardAbortControllerRef.current?.signal);
      }
    } catch (err) {
      if (activeClinicIdRef.current === targetClinicId) {
        setActionError(err instanceof ApiRequestError ? err.apiError.message : failureMessage);
      }
    } finally {
      updatingAppointmentIdsRef.current.delete(id);
      if (activeClinicIdRef.current === targetClinicId) {
        setUpdatingAppointmentIds(new Set(updatingAppointmentIdsRef.current));
      }
    }
  };

  const handleConfirm = (id: string) =>
    runAppointmentAction(id, confirmAppointment, 'Failed to confirm appointment.');

  const handleCancel = (id: string) =>
    runAppointmentAction(id, cancelAppointment, 'Failed to cancel appointment.');

  const handleCompleteCallback = async (id: string) => {
    if (!clinicId || updatingCallbackIdsRef.current.has(id)) {
      return;
    }

    const targetClinicId = clinicId;
    updatingCallbackIdsRef.current.add(id);
    setUpdatingCallbackIds(new Set(updatingCallbackIdsRef.current));
    setActionError(null);
    try {
      await completeCallbackRequest(targetClinicId, id);
      if (activeClinicIdRef.current === targetClinicId) {
        setCallbackRequests((current) => current.filter((callback) => callback.id !== id));
        await loadDashboard(false, dashboardAbortControllerRef.current?.signal);
      }
    } catch (err) {
      if (activeClinicIdRef.current === targetClinicId) {
        setActionError(
          err instanceof ApiRequestError
            ? err.apiError.message
            : 'Failed to mark the callback as completed.',
        );
      }
    } finally {
      updatingCallbackIdsRef.current.delete(id);
      if (activeClinicIdRef.current === targetClinicId) {
        setUpdatingCallbackIds(new Set(updatingCallbackIdsRef.current));
      }
    }
  };

  const handleCreateAppointment = async (data: ManualAppointmentData) => {
    if (!clinicId) {
      throw new Error('Select a clinic before creating an appointment.');
    }

    const targetClinicId = clinicId;
    try {
      await createManualAppointment(
        targetClinicId,
        buildManualAppointmentPayload(data, bookingRules.slotDurationMinutes),
      );
      if (activeClinicIdRef.current === targetClinicId) {
        await loadDashboard(false, dashboardAbortControllerRef.current?.signal);
      }
    } catch (error) {
      throw new Error(
        error instanceof ApiRequestError
          ? error.apiError.message
          : error instanceof Error
            ? error.message
            : 'Failed to create the appointment.',
      );
    }
  };

  const pendingConfirmations = actionableTodayPending.length;
  const callbacks = groupedCallbacks.today.length;
  const missedActions = visibleMissedPending.length + groupedCallbacks.missed.length;
  const pendingStaffActions = pendingConfirmations + callbacks + emergencyAlerts;

  const unfinishedSetup = setup.data && !setup.data.guidanceComplete ? setup.data : null;
  const showSetupWelcome =
    checkInitialSetup && (unfinishedSetup !== null || (setup.status === 'loading' && !setup.data));
  const agentSetupStatus =
    setupCompleted
      ? 'complete'
      : setup.status === 'error'
        ? 'error'
        : setup.status !== 'ready' || !setup.data
          ? 'loading'
          : unfinishedSetup
            ? 'incomplete'
            : 'complete';

  return (
    <>
      <PageHeader
        title={showSetupWelcome ? 'Welcome to your clinic' : 'Home'}
        description={
          showSetupWelcome
            ? 'A few steps to get your clinic ready for bookings.'
            : 'What the receptionist or doctor needs to act on now.'
        }
        actions={
          isAdmin && !dashboardLoading && (
            <div className="relative flex min-w-0 flex-wrap items-center gap-2.5">
              {clinicId && (
                <VoiceMinutesBalance
                  key={`usage:${clinicId}`}
                  clinicId={clinicId}
                  initialUsage={initialVoiceUsage}
                  onUsageChange={setVoiceUsage}
                />
              )}
              <AgentToggle
                key={`agent:${clinicId}`}
                setupStatus={agentSetupStatus}
                onRetrySetup={setup.refresh}
                agentLimitReached={agentLimitReached}
                initialSettings={currentSettings ?? undefined}
              />
              <button
                ref={manualBookingButtonRef}
                type="button"
                onClick={openManualBooking}
                className="rounded-[13px] border border-brand-600 bg-brand-600 px-4 py-2.5 text-sm font-extrabold text-white transition-colors hover:bg-brand-700"
              >
                Add manual booking
              </button>
            </div>
          )
        }
      />

      {unfinishedSetup && (
        <div className={showSetupWelcome ? undefined : 'mb-6'}>
          <ClinicGettingStarted data={unfinishedSetup} compact={!showSetupWelcome} />
        </div>
      )}
      {showSetupWelcome ? (
        !unfinishedSetup && (
          <LoadingState
            title="Checking your clinic setup"
            description="Finding the next step for your clinic."
          />
        )
      ) : dashboardLoading ? (
        <LoadingState
          title="Loading dashboard"
          description="Fetching appointments and clinic settings."
        />
      ) : (
        <>
          <div className="portal-banner mb-6 rounded-[22px] p-6 text-white shadow-card">
            <div className="portal-feature-grid gap-6">
              <div>
                <h2 className="text-xl font-black">
                  {effectiveRole === 'doctor'
                    ? 'Your clinic day at a glance'
                    : `Vaidhyaa dashboard for ${me?.user.name ?? 'your clinic'}`}
                </h2>
                <p className="mt-2 text-sm text-brand-100">
                  {effectiveRole === 'doctor'
                    ? 'You see only your appointments and schedule tools in this milestone shell.'
                    : `${pendingStaffActions} ${pendingStaffActions === 1 ? 'request needs' : 'requests need'} action today.${
                        missedActions > 0
                          ? ` ${missedActions} missed ${
                              missedActions === 1 ? 'request is' : 'requests are'
                            } listed below.`
                          : ''
                      }`}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-extrabold">
                    Agent: {agentLimitReached ? 'Daily limit reached' : agentStatus}
                  </span>
                </div>
              </div>
              <div className="text-center lg:text-left">
                <p className="text-4xl font-black">{pendingStaffActions}</p>
                <p className="text-sm text-brand-100">pending staff actions</p>
              </div>
            </div>
          </div>

          {actionError || clinicProfileError ? (
            <p
              role="alert"
              className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
            >
              {actionError ?? 'Failed to load the clinic timezone for this dashboard.'}
            </p>
          ) : null}

          <div className="portal-dashboard-grid gap-5">
            <section
              aria-labelledby="needs-action-heading"
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <h3 id="needs-action-heading" className="mb-1 text-lg font-bold text-slate-900">
                Needs your action
              </h3>
              <p className="mb-4 text-xs text-slate-500">Pending appointment confirmations for today</p>
              <div className="space-y-3">
                {actionableTodayPending.map((appointment) => (
                  <AppointmentActionCard
                    key={appointment.id}
                    appointment={appointment}
                    isUpdating={updatingAppointmentIds.has(appointment.id)}
                    onConfirm={handleConfirm}
                    onCancel={handleCancel}
                  />
                ))}
                {actionableTodayPending.length === 0 && (
                  <p className="text-sm text-slate-500">No appointments awaiting confirmation today.</p>
                )}
              </div>
            </section>

            <section
              aria-labelledby="today-summary-heading"
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <h3 id="today-summary-heading" className="mb-1 text-lg font-bold text-slate-900">
                Today&apos;s summary
              </h3>
              <p className="mb-4 text-xs text-slate-500">Current clinic-day activity</p>
              <div className="space-y-3">
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <span className="text-sm font-semibold text-slate-700">Total calls</span>
                  <span className="text-lg font-bold text-slate-900">{todayCalls ?? '—'}</span>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <span className="text-sm font-semibold text-slate-700">
                    Pending confirmations
                  </span>
                  <span className="text-lg font-bold text-amber-600">{pendingConfirmations}</span>
                </div>
                <details className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                  <summary className="cursor-pointer px-3 py-2.5 text-sm font-semibold text-slate-700">
                    Appointments booked today
                  </summary>
                  {visibleTodayBookings.length === 0 ? (
                    <p className="px-3 pb-3 text-sm text-slate-500">No appointments were booked today</p>
                  ) : (
                    <ul className="divide-y divide-slate-200 border-t border-slate-200 bg-white">
                      {visibleTodayBookings.map((appointment) => (
                        <TodayBookingListItem
                          key={appointment.id}
                          appointment={appointment}
                          timezone={clinicProfile?.timezone ?? 'Asia/Kolkata'}
                        />
                      ))}
                    </ul>
                  )}
                </details>
              </div>
            </section>

            <section
              aria-labelledby="next-appointments-heading"
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <h3 id="next-appointments-heading" className="mb-1 text-lg font-bold text-slate-900">
                Next appointments
              </h3>
              <p className="mb-4 text-xs text-slate-500">Today&apos;s active appointments</p>
              <div className="space-y-2">
                {visibleTodayAppointments.length === 0 ? (
                  <p className="text-sm text-slate-500">No appointments for today</p>
                ) : (
                  visibleTodayAppointments.map((appointment) => (
                    <div
                      key={appointment.id}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            {appointment.patientName}
                          </p>
                          <p className="text-xs text-slate-500">
                            {formatDoctorName(appointment.doctorName)}
                          </p>
                        </div>
                        <span className="text-sm font-bold text-slate-900">
                          {formatTime(appointment.appointmentTime)}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          {isAdmin && (
            <section
              aria-labelledby="callback-requests-heading"
              className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <h3 id="callback-requests-heading" className="mb-3 text-lg font-bold text-slate-900">
                Callback requests
              </h3>
              {callbacks === 0 ? (
                <p className="text-sm text-slate-500">No pending callback requests for today.</p>
              ) : (
                <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200">
                  {groupedCallbacks.today.map((callback) => (
                    <CallbackActionCard
                      key={callback.id}
                      callback={callback}
                      timezone={clinicProfile?.timezone ?? 'Asia/Kolkata'}
                      isUpdating={updatingCallbackIds.has(callback.id)}
                      onComplete={handleCompleteCallback}
                    />
                  ))}
                </ul>
              )}
            </section>
          )}

          <section
            aria-labelledby="missed-actions-heading"
            className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <h3 id="missed-actions-heading" className="mb-1 text-lg font-bold text-slate-900">
              Missed actions
            </h3>
            <p className="mb-4 text-xs text-slate-500">
              Unconfirmed appointments and incomplete callbacks from earlier days.
            </p>
            {visibleMissedPending.length === 0 && groupedCallbacks.missed.length === 0 ? (
              <p className="text-sm text-slate-500">No missed actions</p>
            ) : (
              <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200">
                {visibleMissedPending.map((appointment) => (
                  <MissedAppointmentListItem
                    key={`appointment-${appointment.id}`}
                    appointment={appointment}
                  />
                ))}
                {groupedCallbacks.missed.map((callback) => (
                  <MissedCallbackListItem
                    key={`callback-${callback.id}`}
                    callback={callback}
                    timezone={clinicProfile?.timezone ?? 'Asia/Kolkata'}
                  />
                ))}
              </ul>
            )}
          </section>

        </>
      )}

      <ManualAppointmentModal
        isOpen={isManualModalOpen}
        returnFocusRef={manualBookingButtonRef}
        onClose={() => setIsManualModalOpen(false)}
        bookingRules={bookingRules}
        clinicTimezone={clinicProfile?.timezone ?? null}
        doctors={doctorOptions}
        services={serviceOptions}
        doctorServiceMappings={doctorServiceMappings}
        referenceDataStatus={manualReferenceStatus}
        referenceDataError={manualReferenceError}
        onRetryReferenceData={() => void loadManualReferenceData(true)}
        onCreateAppointment={handleCreateAppointment}
      />
    </>
  );
}
