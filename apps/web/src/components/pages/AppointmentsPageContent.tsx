'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/AuthProvider';
import { useClinicProfile } from '@/components/clinic/ClinicProfileProvider';
import { ClinicGettingStarted } from '@/components/clinic/ClinicGettingStarted';
import { WorkspaceEmptyState } from '@/components/clinic/WorkspaceEmptyState';
import { PageHeader } from '@/components/layout/PageHeader';
import { PendingAppointments } from '@/components/pages/appointments/PendingAppointments';
import { ConfirmedAppointments } from '@/components/pages/appointments/ConfirmedAppointments';
import { MissedAppointments } from '@/components/pages/appointments/MissedAppointments';
import { VisitedPatients } from '@/components/pages/appointments/VisitedPatients';
import { RescheduleCancelRequests } from '@/components/pages/appointments/RescheduleCancelRequests';
import {
  ManualAppointmentModal,
  type ManualAppointmentData,
} from '@/components/pages/appointments/ManualAppointmentModal';
import { DateInput } from '@/components/ui/DateInput';
import { ErrorState, LoadingState } from '@/components/ui/StateViews';
import { useActiveClinicId } from '@/hooks/useActiveClinicId';
import { useClinicSetupStatus } from '@/hooks/useClinicSetupStatus';
import {
  mapActionRequestRow,
  mapAppointmentActivityRow,
  mapAppointmentRow,
} from '@/lib/api/appointment-mappers';
import {
  cancelAppointment,
  confirmAppointment,
  createManualAppointment,
  fetchAvailableAppointmentSlots,
  fetchAppointmentActionRequests,
  fetchAppointmentActivity,
  fetchAppointments,
  markAppointmentVisited,
  rescheduleAppointment,
  resolveAppointmentActionRequest,
  updateAppointmentPatientName,
} from '@/lib/api/appointments';
import { ApiRequestError } from '@/lib/api/client';
import {
  filterCurrentAndFutureConfirmedAppointments,
  filterCurrentAndFuturePendingAppointments,
  filterMissedPendingAppointments,
  filterRecentAppointments,
  filterRetainedAppointmentActivities,
  getRequestedRescheduleSlot,
  groupAppointmentActionRequests,
} from '@/lib/appointment-filters';
import { fetchDoctorServices, fetchDoctors, fetchServices } from '@/lib/api/clinic-clinical';
import { fetchClinicSettings } from '@/lib/api/clinic-settings';
import { formatCalendarDate } from '@/lib/clinic-time';
import { getClinicDate } from '@/lib/home-dashboard';
import { buildManualAppointmentPayload, DEFAULT_BOOKING_RULES } from '@/lib/manual-appointment';
import { buildPatientHistoryHref } from '@/lib/patient-history-navigation';
import type {
  Appointment,
  AppointmentActionRequest,
  AppointmentActivity,
  BookingRules,
} from '@/components/pages/appointments/types';

function filterByDate<T extends { appointmentDate: string }>(appointments: T[], date: string) {
  if (!date) {
    return appointments;
  }
  return appointments.filter((apt) => apt.appointmentDate === date);
}

const VISIBLE_APPOINTMENT_STATUSES = [
  'pending_confirmation',
  'confirmed',
  'visited',
  'no_show',
] as const;

const SLOT_UNAVAILABLE_MESSAGE = 'No slots are available at that time. Please choose another time.';

type PageDataSelection = {
  showLoading?: boolean;
  includeAppointments?: boolean;
  includeActionRequests?: boolean;
  includeActivity?: boolean;
  includeSettings?: boolean;
};

type ManualReferenceData = {
  doctors: Array<{ id: string; name: string }>;
  services: Array<{ id: string; name: string }>;
  doctorServiceMappings: Array<{ doctorId: string; serviceId: string }>;
};

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export function AppointmentsPageContent() {
  const router = useRouter();
  const { effectiveRole } = useAuth();
  const { profile: clinicProfile, status: clinicProfileStatus } = useClinicProfile();
  const clinicId = useActiveClinicId();
  const isAdmin = effectiveRole === 'admin';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const manualAppointmentButtonRef = useRef<HTMLButtonElement>(null);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [bookingRules, setBookingRules] = useState<BookingRules>(DEFAULT_BOOKING_RULES);
  const [pendingAppointments, setPendingAppointments] = useState<Appointment[]>([]);
  const [confirmedAppointments, setConfirmedAppointments] = useState<Appointment[]>([]);
  const [visitedAppointments, setVisitedAppointments] = useState<Appointment[]>([]);
  const [noShowAppointments, setNoShowAppointments] = useState<Appointment[]>([]);
  const [actionRequests, setActionRequests] = useState<AppointmentActionRequest[]>([]);
  const [appointmentActivities, setAppointmentActivities] = useState<AppointmentActivity[]>([]);
  const [doctorOptions, setDoctorOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [serviceOptions, setServiceOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [doctorServiceMappings, setDoctorServiceMappings] = useState<
    Array<{ doctorId: string; serviceId: string }>
  >([]);
  const [manualReferenceStatus, setManualReferenceStatus] = useState<
    'idle' | 'loading' | 'ready' | 'error'
  >('idle');
  const [manualReferenceError, setManualReferenceError] = useState<string | null>(null);
  const pageLoadSequenceRef = useRef(0);
  const pageLoadAbortRef = useRef<AbortController | null>(null);
  const manualReferenceSequenceRef = useRef(0);
  const manualReferenceAbortRef = useRef<AbortController | null>(null);
  const manualReferenceCacheRef = useRef(new Map<string, ManualReferenceData>());
  const manualReferenceLoadRef = useRef<{
    clinicId: string;
    sequence: number;
    promise: Promise<boolean>;
  } | null>(null);
  const mountedRef = useRef(true);
  const activeClinicIdRef = useRef(clinicId);
  const interactionReadAbortRef = useRef<AbortController | null>(null);

  const loadAppointments = useCallback(
    async ({
      showLoading = true,
      includeAppointments = true,
      includeActionRequests = false,
      includeActivity = false,
      includeSettings = false,
    }: PageDataSelection = {}) => {
      if (!mountedRef.current) {
        return;
      }
      const sequence = pageLoadSequenceRef.current + 1;
      pageLoadSequenceRef.current = sequence;
      pageLoadAbortRef.current?.abort();
      const controller = new AbortController();
      pageLoadAbortRef.current = controller;

      if (!clinicId) {
        setPendingAppointments([]);
        setConfirmedAppointments([]);
        setVisitedAppointments([]);
        setActionRequests([]);
        setAppointmentActivities([]);
        setBookingRules(DEFAULT_BOOKING_RULES);
        setError(null);
        setLoading(false);
        return;
      }

      if (showLoading) {
        setLoading(true);
        setBookingRules(DEFAULT_BOOKING_RULES);
      }
      setError(null);
      try {
        const [rows, requests, activities, settings] = await Promise.all([
          includeAppointments
            ? fetchAppointments(clinicId, VISIBLE_APPOINTMENT_STATUSES, controller.signal)
            : Promise.resolve(null),
          isAdmin && includeActionRequests
            ? fetchAppointmentActionRequests(clinicId, controller.signal)
            : Promise.resolve(null),
          isAdmin && includeActivity
            ? fetchAppointmentActivity(clinicId, controller.signal)
            : Promise.resolve(null),
          isAdmin && includeSettings
            ? fetchClinicSettings(clinicId, controller.signal).catch((settingsError: unknown) => {
                if (isAbortError(settingsError)) {
                  throw settingsError;
                }
                return null;
              })
            : Promise.resolve(null),
        ]);

        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          pageLoadSequenceRef.current !== sequence
        ) {
          return;
        }

        if (rows) {
          const mapped = rows.map(mapAppointmentRow);
          setPendingAppointments(mapped.filter((apt) => apt.status === 'pending_confirmation'));
          setConfirmedAppointments(mapped.filter((apt) => apt.status === 'confirmed'));
          setVisitedAppointments(mapped.filter((apt) => apt.status === 'visited'));
          setNoShowAppointments(mapped.filter((apt) => apt.status === 'no_show'));
        }
        if (requests) {
          setActionRequests(requests.map(mapActionRequestRow));
        }
        if (activities) {
          setAppointmentActivities(activities.map(mapAppointmentActivityRow));
        }

        if (settings) {
          setBookingRules({
            ...DEFAULT_BOOKING_RULES,
            allowDoctorServiceEdit: settings.allow_doctor_service_edit,
          });
        }
      } catch (err) {
        if (
          controller.signal.aborted ||
          !mountedRef.current ||
          pageLoadSequenceRef.current !== sequence ||
          isAbortError(err)
        ) {
          return;
        }
        setError(
          err instanceof ApiRequestError ? err.apiError.message : 'Failed to load appointments.',
        );
      } finally {
        if (pageLoadAbortRef.current === controller) {
          pageLoadAbortRef.current = null;
        }
        if (
          showLoading &&
          mountedRef.current &&
          !controller.signal.aborted &&
          pageLoadSequenceRef.current === sequence
        ) {
          setLoading(false);
        }
      }
    },
    [clinicId, isAdmin],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      interactionReadAbortRef.current?.abort();
      interactionReadAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    activeClinicIdRef.current = clinicId;
    interactionReadAbortRef.current?.abort();
    interactionReadAbortRef.current = null;
  }, [clinicId]);

  useEffect(() => {
    void loadAppointments({
      showLoading: true,
      includeAppointments: true,
      includeActionRequests: isAdmin,
      includeActivity: isAdmin,
      includeSettings: isAdmin,
    });

    return () => {
      pageLoadSequenceRef.current += 1;
      pageLoadAbortRef.current?.abort();
      pageLoadAbortRef.current = null;
    };
  }, [isAdmin, loadAppointments]);

  useEffect(() => {
    manualReferenceSequenceRef.current += 1;
    manualReferenceAbortRef.current?.abort();
    manualReferenceAbortRef.current = null;
    manualReferenceLoadRef.current = null;
    setDoctorOptions([]);
    setServiceOptions([]);
    setDoctorServiceMappings([]);
    setManualReferenceStatus('idle');
    setManualReferenceError(null);
    setIsManualModalOpen(false);

    return () => {
      manualReferenceSequenceRef.current += 1;
      manualReferenceAbortRef.current?.abort();
      manualReferenceAbortRef.current = null;
      manualReferenceLoadRef.current = null;
    };
  }, [clinicId, isAdmin]);

  const applyManualReferenceData = useCallback((data: ManualReferenceData) => {
    setDoctorOptions(data.doctors);
    setServiceOptions(data.services);
    setDoctorServiceMappings(data.doctorServiceMappings);
  }, []);

  const ensureManualReferenceData = useCallback((): Promise<boolean> => {
    if (!clinicId || !isAdmin) {
      return Promise.resolve(false);
    }

    const cached = manualReferenceCacheRef.current.get(clinicId);
    if (cached) {
      applyManualReferenceData(cached);
      setManualReferenceStatus('ready');
      setManualReferenceError(null);
      return Promise.resolve(true);
    }

    const existing = manualReferenceLoadRef.current;
    if (existing?.clinicId === clinicId) {
      return existing.promise;
    }

    const targetClinicId = clinicId;
    const sequence = manualReferenceSequenceRef.current + 1;
    manualReferenceSequenceRef.current = sequence;
    manualReferenceAbortRef.current?.abort();
    const controller = new AbortController();
    manualReferenceAbortRef.current = controller;
    setManualReferenceStatus('loading');
    setManualReferenceError(null);

    const promise = (async () => {
      try {
        const [doctors, services, doctorServices] = await Promise.all([
          fetchDoctors(targetClinicId, controller.signal),
          fetchServices(targetClinicId, controller.signal),
          fetchDoctorServices(targetClinicId, controller.signal),
        ]);

        if (controller.signal.aborted || manualReferenceSequenceRef.current !== sequence) {
          return false;
        }

        const data: ManualReferenceData = {
          doctors: doctors.map((doctor) => ({ id: doctor.id, name: doctor.name })),
          services: services.map((service) => ({ id: service.id, name: service.service_name })),
          doctorServiceMappings: doctorServices
            .filter((mapping) => mapping.active)
            .map((mapping) => ({
              doctorId: mapping.doctor_id,
              serviceId: mapping.clinic_service_id,
            })),
        };
        manualReferenceCacheRef.current.set(targetClinicId, data);
        applyManualReferenceData(data);
        setManualReferenceStatus('ready');
        return true;
      } catch (referenceError) {
        if (
          controller.signal.aborted ||
          isAbortError(referenceError) ||
          manualReferenceSequenceRef.current !== sequence
        ) {
          return false;
        }

        controller.abort();
        setManualReferenceStatus('error');
        setManualReferenceError(
          referenceError instanceof ApiRequestError
            ? referenceError.apiError.message
            : 'Unable to load appointment booking options. Please try again.',
        );
        return false;
      } finally {
        if (manualReferenceAbortRef.current === controller) {
          manualReferenceAbortRef.current = null;
        }
        if (manualReferenceLoadRef.current?.sequence === sequence) {
          manualReferenceLoadRef.current = null;
        }
      }
    })();

    manualReferenceLoadRef.current = { clinicId: targetClinicId, sequence, promise };
    return promise;
  }, [applyManualReferenceData, clinicId, isAdmin]);

  const handleOpenManualAppointment = useCallback(async () => {
    const ready = await ensureManualReferenceData();
    if (ready) {
      setIsManualModalOpen(true);
    }
  }, [ensureManualReferenceData]);

  const doctors = useMemo(() => {
    const map = new Map<string, string>(doctorOptions.map((d) => [d.id, d.name]));
    for (const apt of [
      ...pendingAppointments,
      ...confirmedAppointments,
      ...visitedAppointments,
      ...noShowAppointments,
    ]) {
      map.set(apt.doctorId, apt.doctorName);
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [
    doctorOptions,
    pendingAppointments,
    confirmedAppointments,
    visitedAppointments,
    noShowAppointments,
  ]);

  const services = useMemo(() => {
    const map = new Map<string, string>(serviceOptions.map((s) => [s.id, s.name]));
    for (const apt of [
      ...pendingAppointments,
      ...confirmedAppointments,
      ...visitedAppointments,
      ...noShowAppointments,
    ]) {
      map.set(apt.serviceId, apt.serviceName);
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [
    serviceOptions,
    pendingAppointments,
    confirmedAppointments,
    visitedAppointments,
    noShowAppointments,
  ]);

  const [clinicNow, setClinicNow] = useState<{ date: string; time: string } | null>(null);
  const clinicDate = clinicNow?.date ?? null;
  useEffect(() => {
    const timezone = clinicProfile?.timezone;
    if (!timezone) {
      setClinicNow(null);
      return;
    }
    const refreshClinicClock = () => {
      try {
        const now = new Date();
        const date = getClinicDate(now, timezone);
        const time = new Intl.DateTimeFormat('en-GB', {
          timeZone: timezone,
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        }).format(now);
        setClinicNow({ date, time });
      } catch {
        setClinicNow(null);
      }
    };
    const refreshFromServer = () => {
      if (document.visibilityState === 'hidden') return;
      refreshClinicClock();
      // Sarvam can submit a request while this page is already open. Refresh
      // bookings and requests together so the old booking is not left actionable.
      void loadAppointments({
        showLoading: false,
        includeActionRequests: isAdmin,
        includeActivity: isAdmin,
      });
    };
    refreshClinicClock();
    const timer = window.setInterval(refreshFromServer, 60_000);
    document.addEventListener('visibilitychange', refreshFromServer);
    window.addEventListener('focus', refreshFromServer);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshFromServer);
      window.removeEventListener('focus', refreshFromServer);
    };
  }, [clinicProfile?.timezone, isAdmin, loadAppointments]);

  const currentAndFuturePending = useMemo(
    () =>
      clinicDate ? filterCurrentAndFuturePendingAppointments(pendingAppointments, clinicDate) : [],
    [clinicDate, pendingAppointments],
  );

  const missedPending = useMemo(
    () => (clinicDate ? filterMissedPendingAppointments(pendingAppointments, clinicDate) : []),
    [clinicDate, pendingAppointments],
  );

  const currentAndFutureConfirmed = useMemo(
    () =>
      clinicDate
        ? filterCurrentAndFutureConfirmedAppointments(confirmedAppointments, clinicDate)
        : [],
    [clinicDate, confirmedAppointments],
  );

  const pendingRescheduleIds = new Set(
    actionRequests
      .filter((request) => request.actionType === 'reschedule' && request.status === 'pending')
      .map((request) => request.appointmentId),
  );
  const visiblePending = filterByDate(
    currentAndFuturePending.filter((appointment) => !pendingRescheduleIds.has(appointment.id)),
    selectedDate,
  );
  const visibleMissed = filterByDate(
    missedPending.filter((appointment) => !pendingRescheduleIds.has(appointment.id)),
    selectedDate,
  );
  const visibleConfirmed = filterByDate(
    currentAndFutureConfirmed.filter((appointment) => !pendingRescheduleIds.has(appointment.id)),
    selectedDate,
  );
  const visibleVisited = clinicDate
    ? filterByDate(filterRecentAppointments(visitedAppointments, clinicDate), selectedDate)
    : [];
  const visibleNoShows = clinicDate
    ? filterByDate(filterRecentAppointments(noShowAppointments, clinicDate), selectedDate)
    : [];
  const selectedDateLabel = formatCalendarDate(selectedDate);
  // Pending requests still belong to their current appointment, not an unapproved proposed slot.
  const appointmentDates = new Map(
    [
      ...pendingAppointments,
      ...confirmedAppointments,
      ...visitedAppointments,
      ...noShowAppointments,
    ].map((appointment) => [appointment.id, appointment.appointmentDate]),
  );
  const { pending: pendingActionRequests, missed: missedReschedules } = useMemo(
    () => groupAppointmentActionRequests(actionRequests, clinicNow, selectedDate),
    [actionRequests, clinicNow, selectedDate],
  );
  const visibleActionRequests = selectedDate
    ? pendingActionRequests.filter(
        (request) => appointmentDates.get(request.appointmentId) === selectedDate,
      )
    : pendingActionRequests;
  // Resolve the latest event before filtering so an older matching change cannot reappear.
  const visibleAppointmentActivities = useMemo(
    () =>
      clinicDate && clinicProfile?.timezone
        ? filterByDate(
            filterRetainedAppointmentActivities(
              appointmentActivities,
              clinicDate,
              clinicProfile.timezone,
            ),
            selectedDate,
          )
        : [],
    [appointmentActivities, clinicDate, clinicProfile?.timezone, selectedDate],
  );

  const pendingEmptyMessage =
    clinicProfileStatus === 'error' || (clinicProfileStatus === 'ready' && !clinicDate)
      ? 'Unable to determine the clinic date. Retry loading the clinic profile.'
      : clinicProfileStatus !== 'ready'
        ? 'Loading current and upcoming confirmations…'
        : selectedDateLabel
          ? `No pending appointments for ${selectedDateLabel}.`
          : 'No current or upcoming pending appointments';

  const showWelcome =
    isAdmin &&
    Boolean(clinicId) &&
    !loading &&
    !error &&
    !selectedDate &&
    pendingAppointments.length === 0 &&
    confirmedAppointments.length === 0 &&
    visitedAppointments.length === 0 &&
    noShowAppointments.length === 0 &&
    actionRequests.length === 0 &&
    appointmentActivities.length === 0;
  const setup = useClinicSetupStatus(isAdmin && Boolean(clinicId) && !loading && !error);
  const canCreateManualAppointment =
    isAdmin && setup.data?.steps.find((step) => step.id === 'doctors')?.complete === true;

  const handleConfirm = async (id: string) => {
    if (!clinicId) {
      return;
    }
    const targetClinicId = clinicId;
    await confirmAppointment(targetClinicId, id);
    if (mountedRef.current && activeClinicIdRef.current === targetClinicId) {
      await loadAppointments({ showLoading: false });
    }
  };

  const handleEditTime = async (id: string, newDate: string, newTime: string) => {
    if (!clinicId) {
      throw new Error('Select a clinic before editing an appointment.');
    }

    const targetClinicId = clinicId;
    const appointment = [...pendingAppointments, ...confirmedAppointments].find(
      (item) => item.id === id,
    );
    if (!appointment) {
      throw new Error('Appointment could not be found. Reload the page and try again.');
    }

    if (newDate === appointment.appointmentDate && newTime === appointment.appointmentTime) {
      return;
    }

    interactionReadAbortRef.current?.abort();
    const controller = new AbortController();
    interactionReadAbortRef.current = controller;
    const slots = await fetchAvailableAppointmentSlots(
      targetClinicId,
      {
        doctor_id: appointment.doctorId,
        clinic_service_id: appointment.serviceId,
        date: newDate,
      },
      controller.signal,
    );
    if (
      controller.signal.aborted ||
      !mountedRef.current ||
      activeClinicIdRef.current !== targetClinicId
    ) {
      return;
    }
    const targetSlot = slots.find((slot) => {
      const match = slot.appointment_start.trim().match(/^(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2})/);
      return match?.[1] === newDate && match[2] === newTime && slot.available_count > 0;
    });

    if (!targetSlot) {
      throw new Error(SLOT_UNAVAILABLE_MESSAGE);
    }

    await rescheduleAppointment(targetClinicId, appointment.id, targetSlot.slot_id);
    if (mountedRef.current && activeClinicIdRef.current === targetClinicId) {
      await loadAppointments({ showLoading: false, includeActivity: isAdmin });
    }
  };

  const handleCancel = async (id: string) => {
    if (!clinicId) {
      throw new Error('Select a clinic before cancelling an appointment.');
    }
    const targetClinicId = clinicId;
    await cancelAppointment(targetClinicId, id);
    if (mountedRef.current && activeClinicIdRef.current === targetClinicId) {
      await loadAppointments({ showLoading: false, includeActivity: isAdmin });
    }
  };

  const handleEditPatientName = async (appointmentId: string, patientName: string) => {
    if (!clinicId) {
      throw new Error('Select a clinic before editing a patient name.');
    }
    const targetClinicId = clinicId;
    await updateAppointmentPatientName(targetClinicId, appointmentId, patientName);
    if (mountedRef.current && activeClinicIdRef.current === targetClinicId) {
      await loadAppointments({
        showLoading: false,
        includeAppointments: true,
        includeActionRequests: isAdmin,
        includeActivity: isAdmin,
      });
    }
  };

  const handleMarkVisited = async (id: string, visitReason: string) => {
    if (!clinicId) {
      return;
    }
    const appointment = confirmedAppointments.find((item) => item.id === id);
    if (!clinicDate || !appointment || appointment.appointmentDate !== clinicDate) {
      throw new Error('Appointments can be marked visited only on their scheduled date.');
    }
    const targetClinicId = clinicId;
    await markAppointmentVisited(targetClinicId, id, {
      visit_reason: visitReason,
    });
    if (mountedRef.current && activeClinicIdRef.current === targetClinicId) {
      await loadAppointments({ showLoading: false });
    }
  };

  const handleViewHistory = (patientPhone: string, appointmentId?: string) => {
    if (!clinicId) return;
    router.push(
      buildPatientHistoryHref({
        role: effectiveRole,
        phone: patientPhone,
        appointmentId,
        clinicId,
      }),
    );
  };

  const handleCreateAppointment = async (data: ManualAppointmentData) => {
    if (!clinicId) {
      throw new Error('Select a clinic before creating an appointment.');
    }

    const targetClinicId = clinicId;
    await createManualAppointment(
      targetClinicId,
      buildManualAppointmentPayload(data, bookingRules.slotDurationMinutes),
    );
    if (mountedRef.current && activeClinicIdRef.current === targetClinicId) {
      await loadAppointments({ showLoading: false });
    }
  };

  const handleApproveReschedule = async (requestId: string, newDate: string, newTime: string) => {
    if (!clinicId) {
      return;
    }
    const targetClinicId = clinicId;
    const request = actionRequests.find((r) => r.id === requestId);
    if (!request) {
      throw new Error('Appointment request could not be found. Reload the page and try again.');
    }

    let newSlotId = request.requestedNewSlotId ?? undefined;
    const requestedSlot = getRequestedRescheduleSlot(request);
    if (
      !newSlotId ||
      newDate !== requestedSlot.date ||
      newTime !== (requestedSlot.time || request.requestedTime)
    ) {
      interactionReadAbortRef.current?.abort();
      const controller = new AbortController();
      interactionReadAbortRef.current = controller;
      const slots = await fetchAvailableAppointmentSlots(
        targetClinicId,
        {
          doctor_id: request.doctorId,
          clinic_service_id: request.serviceId,
          date: newDate,
        },
        controller.signal,
      );
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        activeClinicIdRef.current !== targetClinicId
      ) {
        return;
      }
      newSlotId = slots.find((slot) => {
        const match = slot.appointment_start.trim().match(/^(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2})/);
        return match?.[1] === newDate && match[2] === newTime && slot.available_count > 0;
      })?.slot_id;
    }

    if (!newSlotId) {
      throw new Error(SLOT_UNAVAILABLE_MESSAGE);
    }

    await resolveAppointmentActionRequest(targetClinicId, requestId, {
      status: 'approved',
      new_slot_id: newSlotId,
    });
    if (mountedRef.current && activeClinicIdRef.current === targetClinicId) {
      await loadAppointments({
        showLoading: false,
        includeActionRequests: true,
        includeActivity: true,
      });
    }
  };

  const handleRejectRequest = async (requestId: string) => {
    if (!clinicId) {
      return;
    }
    const targetClinicId = clinicId;
    await resolveAppointmentActionRequest(targetClinicId, requestId, { status: 'rejected' });
    if (mountedRef.current && activeClinicIdRef.current === targetClinicId) {
      await loadAppointments({
        showLoading: false,
        includeActionRequests: true,
      });
    }
  };

  const handleCancelAppointment = async (requestId: string) => {
    if (!clinicId) {
      return;
    }
    const targetClinicId = clinicId;
    await resolveAppointmentActionRequest(targetClinicId, requestId, { status: 'approved' });
    if (mountedRef.current && activeClinicIdRef.current === targetClinicId) {
      await loadAppointments({
        showLoading: false,
        includeActionRequests: true,
        includeActivity: true,
      });
    }
  };

  const manualAppointmentAction = canCreateManualAppointment ? (
    <div className="flex max-w-md flex-col items-end gap-2">
      <button
        ref={manualAppointmentButtonRef}
        type="button"
        onClick={() => void handleOpenManualAppointment()}
        disabled={manualReferenceStatus === 'loading'}
        className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white hover:bg-brand-800 disabled:cursor-wait disabled:opacity-60"
      >
        {manualReferenceStatus === 'loading' ? 'Loading booking options…' : 'New appointment'}
      </button>
      {manualReferenceError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-end gap-2 text-right text-xs font-semibold text-red-600"
        >
          <span>{manualReferenceError}</span>
          <button
            type="button"
            onClick={() => void handleOpenManualAppointment()}
            className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 font-bold text-red-700 hover:bg-red-100"
          >
            Retry
          </button>
        </div>
      ) : null}
    </div>
  ) : null;

  if (loading) {
    return (
      <>
        <PageHeader title="Appointments" description="Loading appointments from the API." />
        <LoadingState
          title="Loading appointments"
          description="Fetching clinic appointment data."
        />
      </>
    );
  }

  if (error) {
    return (
      <>
        <PageHeader title="Appointments" description="Clinic appointments from the API." />
        <ErrorState title="Could not load appointments" description={error}>
          <button
            type="button"
            onClick={() =>
              void loadAppointments({
                showLoading: true,
                includeAppointments: true,
                includeActionRequests: isAdmin,
                includeActivity: isAdmin,
                includeSettings: isAdmin,
              })
            }
            className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white"
          >
            Retry
          </button>
        </ErrorState>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Appointments"
        description={
          effectiveRole === 'doctor'
            ? 'Your pending requests, confirmed bookings, and reschedules.'
            : 'Pending requests from voice bot, confirmed bookings, and reschedules.'
        }
      />

      {showWelcome ? (
        <div className="space-y-4">
          {setup.data && !setup.data.guidanceComplete ? (
            <ClinicGettingStarted
              data={setup.data}
              title="Get your clinic ready for appointments"
              description="Add your doctors and services, then set clinic hours and doctor schedules. Your bookings and appointment updates will appear here."
            />
          ) : setup.status === 'loading' && !setup.data ? (
            <LoadingState
              title="Checking your clinic setup"
              description="Finding the next step for your clinic."
            />
          ) : (
            <WorkspaceEmptyState
              icon="calendar"
              title="Your appointments will appear here"
              description={
                canCreateManualAppointment
                  ? 'Create an appointment manually or receive a booking through your voice assistant. Manage appointments and patient visits here as bookings come in.'
                  : 'Appointments from your voice assistant will appear here. Add a doctor in Clinic setup before creating a manual appointment.'
              }
              features={[
                'Confirm booking requests',
                'Track visits and missed appointments',
                'Review reschedules and cancellations',
              ]}
            >
              {manualAppointmentAction}
              <Link
                href="/clinic-setup"
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
              >
                Review clinic setup
              </Link>
            </WorkspaceEmptyState>
          )}
          {canCreateManualAppointment &&
          ((setup.data && !setup.data.guidanceComplete) ||
            (setup.status === 'loading' && !setup.data)) ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4">
              <p className="text-sm text-slate-600">You can also add an appointment manually.</p>
              {manualAppointmentAction}
            </div>
          ) : null}
          {setup.error ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            >
              <p>We couldn’t check your clinic setup. You can review it or try again.</p>
              <button
                type="button"
                onClick={setup.refresh}
                className="font-bold underline underline-offset-4"
              >
                Retry setup check
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex min-w-0 flex-wrap gap-2">
              <button
                onClick={() => setSelectedDate('')}
                className="min-w-0 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100"
              >
                All dates
              </button>
              <DateInput
                aria-label="Filter appointments by date"
                value={selectedDate}
                onValueChange={setSelectedDate}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100"
              />
            </div>
            {isAdmin ? manualAppointmentAction : null}
          </div>

          {selectedDate && (
            <p className="mb-4 text-sm font-bold text-slate-600">
              Showing appointments for: {selectedDateLabel}
            </p>
          )}

          <div className="portal-card-grid gap-4">
            <PendingAppointments
              appointments={visiblePending}
              emptyMessage={pendingEmptyMessage}
              onConfirm={(id) => void handleConfirm(id)}
              onEditTime={handleEditTime}
              onCancel={handleCancel}
              onEditPatientName={handleEditPatientName}
              onViewHistory={handleViewHistory}
            />
            <ConfirmedAppointments
              appointments={visibleConfirmed}
              dateLabel={selectedDateLabel}
              minimumEditDate={clinicDate ?? undefined}
              currentClinicDate={clinicDate ?? undefined}
              onEditTime={handleEditTime}
              onCancel={handleCancel}
              onEditPatientName={handleEditPatientName}
              onMarkVisited={handleMarkVisited}
              onViewHistory={handleViewHistory}
            />
            <MissedAppointments
              appointments={visibleMissed}
              dateLabel={selectedDateLabel}
              onEditPatientName={handleEditPatientName}
              missedReschedules={{
                requests: missedReschedules,
                onApproveReschedule: handleApproveReschedule,
                onRejectRequest: handleRejectRequest,
              }}
            />
            <VisitedPatients
              appointments={visibleVisited}
              dateLabel={selectedDateLabel}
              onViewHistory={handleViewHistory}
              onEditPatientName={handleEditPatientName}
            />
            <MissedAppointments
              kind="no_show"
              appointments={visibleNoShows}
              dateLabel={selectedDateLabel}
              onEditPatientName={handleEditPatientName}
            />
            {isAdmin && (
              <RescheduleCancelRequests
                requests={visibleActionRequests}
                activities={visibleAppointmentActivities}
                dateLabel={selectedDateLabel}
                onApproveReschedule={handleApproveReschedule}
                onRejectRequest={handleRejectRequest}
                onCancelAppointment={handleCancelAppointment}
                onEditPatientName={handleEditPatientName}
              />
            )}
          </div>
        </>
      )}

      <ManualAppointmentModal
        isOpen={isManualModalOpen}
        returnFocusRef={manualAppointmentButtonRef}
        onClose={() => setIsManualModalOpen(false)}
        bookingRules={bookingRules}
        clinicTimezone={clinicProfile?.timezone ?? null}
        doctors={doctors}
        services={services}
        doctorServiceMappings={doctorServiceMappings}
        onCreateAppointment={handleCreateAppointment}
      />
    </>
  );
}
