'use client';

import { formatDoctorName } from '@/lib/doctor-name';

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { DigitsInput } from '@/components/ui/DigitsInput';
import { useActiveClinicId } from '@/hooks/useActiveClinicId';
import { useModalFocus } from '@/hooks/useModalFocus';
import {
  fetchAvailableAppointmentSlots,
  type AppointmentAvailableSlotApiRow,
} from '@/lib/api/appointments';
import { fetchHolidays, searchPatientHistory, type HolidayApiRow } from '@/lib/api/clinic-clinical';
import { isAbortError } from '@/lib/api/client';
import { getClinicDate } from '@/lib/home-dashboard';
import type { BookingRules } from './types';

interface ManualAppointmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  returnFocusRef?: RefObject<HTMLButtonElement | null>;
  bookingRules: BookingRules;
  clinicTimezone: string | null;
  doctors: Array<{ id: string; name: string }>;
  services: Array<{ id: string; name: string }>;
  doctorServiceMappings: Array<{ doctorId: string; serviceId: string }>;
  referenceDataStatus?: 'idle' | 'loading' | 'ready' | 'error';
  referenceDataError?: string | null;
  onRetryReferenceData?: () => void;
  onCreateAppointment: (data: ManualAppointmentData) => Promise<void>;
}

export interface ManualAppointmentData {
  patientName: string;
  patientPhone: string;
  patientAge: string;
  patientDateOfBirth: string;
  doctorId: string;
  serviceId: string;
  appointmentDate: string;
  appointmentTime: string;
  reasonForVisit: string;
  visitType: 'new' | 'follow_up';
  overrideReason?: string | undefined;
  slotId?: string | undefined;
  appointmentStart?: string | undefined;
  appointmentEnd?: string | undefined;
}

type SlotOption = {
  slotId: string;
  appointmentStart: string;
  appointmentEnd: string;
  label: string;
  availableCount: number;
};

type CalendarDay = {
  date: Date;
  isoDate: string;
  inCurrentMonth: boolean;
};

const WEEKDAY_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseIsoDate(value: string): Date | null {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match?.[1] || !match[2] || !match[3]) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return null;
  }
  return parsed;
}

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addMonths(date: Date, delta: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + delta, 1);
}

function formatDisplayDate(isoDate: string): string {
  const parsed = parseIsoDate(isoDate);
  if (!parsed) {
    return isoDate;
  }
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function monthLabel(date: Date): string {
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function buildCalendarDays(visibleMonth: Date): CalendarDay[] {
  const firstDay = startOfMonth(visibleMonth);
  const firstCell = new Date(firstDay);
  firstCell.setDate(firstCell.getDate() - firstDay.getDay());

  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(firstCell);
    date.setDate(firstCell.getDate() + index);
    return {
      date,
      isoDate: formatIsoDate(date),
      inCurrentMonth: date.getMonth() === visibleMonth.getMonth(),
    };
  });
}

function getCurrentClinicDate(timezone: string | null): string | null {
  if (!timezone) {
    return null;
  }

  try {
    return getClinicDate(new Date(), timezone);
  } catch {
    return null;
  }
}

function extractTime(isoLike: string): string {
  const match = isoLike.match(/(?:T|\s)(\d{2}:\d{2})/);
  return match?.[1] ?? '';
}

function formatSlotLabel(isoLike: string): string {
  const value = extractTime(isoLike);
  const [hoursRaw, minutesRaw] = value.split(':');
  const hours = Number(hoursRaw);
  const minutes = minutesRaw ?? '00';
  if (Number.isNaN(hours)) {
    return isoLike;
  }
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const displayHours = hours % 12 || 12;
  return `${String(displayHours).padStart(2, '0')}:${minutes} ${suffix}`;
}

function mapSlots(rows: AppointmentAvailableSlotApiRow[]): SlotOption[] {
  return rows.map((row) => ({
    slotId: row.slot_id,
    appointmentStart: row.appointment_start,
    appointmentEnd: row.appointment_end,
    label: formatSlotLabel(row.appointment_start),
    availableCount: row.available_count,
  }));
}

function normalizePhone(value: string): string {
  return value.replace(/\D/g, '');
}

function normalizeName(value: string): string {
  return value.toLowerCase().trim().replace(/\s+/g, ' ');
}

function phoneMatches(storedPhone: string | null, inputDigits: string): boolean {
  if (!storedPhone) {
    return false;
  }
  const storedDigits = normalizePhone(storedPhone);
  if (!storedDigits || !inputDigits) {
    return false;
  }
  return (
    storedDigits === inputDigits ||
    storedDigits.endsWith(inputDigits) ||
    inputDigits.endsWith(storedDigits)
  );
}

export function ManualAppointmentModal({
  isOpen,
  onClose,
  returnFocusRef,
  bookingRules: _bookingRules,
  clinicTimezone,
  doctors,
  services,
  doctorServiceMappings,
  referenceDataStatus = 'ready',
  referenceDataError = null,
  onRetryReferenceData,
  onCreateAppointment,
}: ManualAppointmentModalProps) {
  const { effectiveRole, clinicRole } = useAuth();
  const clinicId = useActiveClinicId();
  const isAdmin = effectiveRole === 'admin';
  const currentDoctorId = clinicRole?.doctor_id;

  const [formData, setFormData] = useState<ManualAppointmentData>({
    patientName: '',
    patientPhone: '',
    patientAge: '',
    patientDateOfBirth: '',
    doctorId: currentDoctorId || doctors[0]?.id || '',
    serviceId: services[0]?.id || '',
    appointmentDate: '',
    appointmentTime: '',
    reasonForVisit: '',
    visitType: 'new',
    overrideReason: '',
  });

  const [todayIsoDate, setTodayIsoDate] = useState<string | null>(() =>
    getCurrentClinicDate(clinicTimezone),
  );
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const clinicToday = getCurrentClinicDate(clinicTimezone);
    return startOfMonth((clinicToday && parseIsoDate(clinicToday)) || new Date());
  });
  const [holidayRows, setHolidayRows] = useState<HolidayApiRow[]>([]);
  const datePickerRef = useRef<HTMLDivElement | null>(null);

  const [showOverride, setShowOverride] = useState(false);
  // Keep manual input separate from the selected DB slot. Until edited, seed
  // the manual field from that slot without discarding the original selection.
  const [manualOverrideTime, setManualOverrideTime] = useState<string | null>(null);
  const effectiveAppointmentTime = showOverride
    ? (manualOverrideTime ?? formData.appointmentTime)
    : formData.appointmentTime;
  const [slotOptions, setSlotOptions] = useState<SlotOption[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [followupIdentityHint, setFollowupIdentityHint] = useState<string | null>(null);
  const [checkingFollowupIdentity, setCheckingFollowupIdentity] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const refreshClinicDate = () => {
      const clinicToday = getCurrentClinicDate(clinicTimezone);
      setTodayIsoDate(clinicToday);
      if (!clinicToday) {
        setIsDatePickerOpen(false);
        return;
      }

      const currentMonth = parseIsoDate(clinicToday);
      if (!currentMonth) {
        return;
      }
      setCalendarMonth((previous) =>
        formatIsoDate(previous).slice(0, 7) < clinicToday.slice(0, 7)
          ? startOfMonth(currentMonth)
          : previous,
      );
    };

    refreshClinicDate();
    const timer = window.setInterval(refreshClinicDate, 60_000);
    document.addEventListener('visibilitychange', refreshClinicDate);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshClinicDate);
    };
  }, [clinicTimezone, isOpen]);

  useEffect(() => {
    setManualOverrideTime(null);
  }, [formData.appointmentDate, formData.doctorId, formData.serviceId]);

  const availableDoctors = useMemo(
    () => (isAdmin ? doctors : doctors.filter((doctor) => doctor.id === currentDoctorId)),
    [currentDoctorId, doctors, isAdmin],
  );

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    setSubmitError(null);
    setFormData((previous) => {
      const currentDoctorIsAvailable = availableDoctors.some(
        (doctor) => doctor.id === previous.doctorId,
      );
      const doctorId = currentDoctorIsAvailable
        ? previous.doctorId
        : (availableDoctors[0]?.id ?? '');

      if (doctorId === previous.doctorId) {
        return previous;
      }

      return {
        ...previous,
        doctorId,
        serviceId: '',
        slotId: '',
        appointmentTime: '',
        appointmentStart: undefined,
        appointmentEnd: undefined,
      };
    });
  }, [availableDoctors, isOpen]);

  const serviceOptionsForDoctor = useMemo(() => {
    if (!formData.doctorId) {
      return services;
    }

    const allowedServiceIds = new Set(
      doctorServiceMappings
        .filter((mapping) => mapping.doctorId === formData.doctorId)
        .map((mapping) => mapping.serviceId),
    );

    if (allowedServiceIds.size === 0) {
      return services;
    }

    return services.filter((service) => allowedServiceIds.has(service.id));
  }, [doctorServiceMappings, formData.doctorId, services]);

  useEffect(() => {
    if (!isOpen || !formData.doctorId) {
      return;
    }

    if (serviceOptionsForDoctor.length === 0) {
      return;
    }

    const currentStillValid = serviceOptionsForDoctor.some(
      (service) => service.id === formData.serviceId,
    );
    if (currentStillValid) {
      return;
    }

    const fallbackService = serviceOptionsForDoctor[0];
    if (!fallbackService) {
      return;
    }

    setFormData((previous) => ({
      ...previous,
      serviceId: fallbackService.id,
      slotId: '',
      appointmentTime: '',
      appointmentStart: undefined,
      appointmentEnd: undefined,
    }));
  }, [formData.doctorId, formData.serviceId, isOpen, serviceOptionsForDoctor]);

  const selectedSlot = useMemo(
    () => slotOptions.find((slot) => slot.slotId === formData.slotId),
    [slotOptions, formData.slotId],
  );

  const holidayByDate = useMemo(() => {
    const map = new Map<string, string>();
    for (const holiday of holidayRows) {
      if (!holiday.active) {
        continue;
      }
      if (
        !holiday.applies_to_clinic &&
        (!formData.doctorId || !holiday.doctor_ids.includes(formData.doctorId))
      ) {
        continue;
      }
      map.set(holiday.holiday_date, holiday.reason?.trim() || 'Holiday');
    }
    return map;
  }, [formData.doctorId, holidayRows]);

  const calendarDays = useMemo(() => buildCalendarDays(calendarMonth), [calendarMonth]);

  useEffect(() => {
    if (!isOpen) {
      setIsDatePickerOpen(false);
      return;
    }
    if (!clinicId) {
      setHolidayRows([]);
      return;
    }

    const controller = new AbortController();
    void (async () => {
      try {
        const holidays = await fetchHolidays(clinicId, controller.signal);
        if (!controller.signal.aborted) {
          setHolidayRows(holidays.filter((row) => row.active));
        }
      } catch (error) {
        if (!controller.signal.aborted && !isAbortError(error)) {
          setHolidayRows([]);
        }
      }
    })();

    return () => {
      controller.abort();
    };
  }, [clinicId, isOpen]);

  useEffect(() => {
    if (!isDatePickerOpen) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (!(event.target instanceof Node)) {
        return;
      }
      if (!datePickerRef.current?.contains(event.target)) {
        setIsDatePickerOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [isDatePickerOpen]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    if (
      !clinicId ||
      !formData.doctorId ||
      !formData.serviceId ||
      !formData.appointmentDate ||
      !todayIsoDate ||
      formData.appointmentDate < todayIsoDate
    ) {
      setSlotOptions([]);
      setSlotsError(null);
      setSlotsLoading(false);
      return;
    }

    const controller = new AbortController();

    const loadSlots = async () => {
      setSlotsLoading(true);
      setSlotsError(null);
      try {
        const rows = await fetchAvailableAppointmentSlots(
          clinicId,
          {
            doctor_id: formData.doctorId,
            clinic_service_id: formData.serviceId,
            date: formData.appointmentDate,
          },
          controller.signal,
        );
        if (controller.signal.aborted) {
          return;
        }
        const mapped = mapSlots(rows);
        setSlotOptions(mapped);
        if (mapped.length > 0) {
          const nextSlot = mapped[0];
          if (!nextSlot) {
            return;
          }
          setFormData((previous) => {
            const stillValid =
              previous.slotId && mapped.some((slot) => slot.slotId === previous.slotId);
            const chosen = stillValid
              ? mapped.find((slot) => slot.slotId === previous.slotId)
              : nextSlot;
            if (!chosen) {
              return previous;
            }
            return {
              ...previous,
              slotId: chosen.slotId,
              appointmentTime: extractTime(chosen.appointmentStart),
              appointmentStart: chosen.appointmentStart,
              appointmentEnd: chosen.appointmentEnd,
            };
          });
        } else {
          setFormData((previous) => ({
            ...previous,
            slotId: '',
            appointmentTime: '',
            appointmentStart: undefined,
            appointmentEnd: undefined,
          }));
        }
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) {
          return;
        }
        setSlotOptions([]);
        setFormData((previous) => ({
          ...previous,
          slotId: '',
          appointmentTime: '',
          appointmentStart: undefined,
          appointmentEnd: undefined,
        }));
        setSlotsError(error instanceof Error ? error.message : 'Failed to load available slots.');
      } finally {
        if (!controller.signal.aborted) {
          setSlotsLoading(false);
        }
      }
    };

    void loadSlots();

    return () => {
      controller.abort();
    };
  }, [
    clinicId,
    formData.appointmentDate,
    formData.doctorId,
    formData.serviceId,
    isOpen,
    todayIsoDate,
  ]);

  useEffect(() => {
    if (!isOpen || !clinicId || formData.visitType !== 'follow_up') {
      setFollowupIdentityHint(null);
      setCheckingFollowupIdentity(false);
      return;
    }

    const phoneDigits = normalizePhone(formData.patientPhone);
    const normalizedPatientName = normalizeName(formData.patientName);
    const hasDob = formData.patientDateOfBirth.trim().length > 0;

    if (hasDob || phoneDigits.length !== 10 || normalizedPatientName.length < 2) {
      setFollowupIdentityHint(null);
      setCheckingFollowupIdentity(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      void (async () => {
        setCheckingFollowupIdentity(true);
        try {
          const rows = await searchPatientHistory(
            clinicId,
            {
              phone: formData.patientPhone.trim(),
              name: formData.patientName.trim(),
            },
            controller.signal,
          );
          if (controller.signal.aborted) {
            return;
          }

          const exactMatches = rows.filter((patient) => {
            const sameName = normalizeName(patient.name) === normalizedPatientName;
            const samePhone = phoneMatches(patient.phone, phoneDigits);
            return sameName && samePhone;
          });

          setFollowupIdentityHint(
            exactMatches.length > 1
              ? 'Please enter DOB to identify existing patient exactly.'
              : null,
          );
        } catch (error) {
          if (!controller.signal.aborted && !isAbortError(error)) {
            setFollowupIdentityHint(null);
          }
        } finally {
          if (!controller.signal.aborted) {
            setCheckingFollowupIdentity(false);
          }
        }
      })();
    }, 350);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [
    clinicId,
    formData.patientDateOfBirth,
    formData.patientName,
    formData.patientPhone,
    formData.visitType,
    isOpen,
  ]);

  const resetForm = () => {
    setFormData({
      patientName: '',
      patientPhone: '',
      patientAge: '',
      patientDateOfBirth: '',
      doctorId: currentDoctorId || availableDoctors[0]?.id || '',
      serviceId: services[0]?.id || '',
      appointmentDate: '',
      appointmentTime: '',
      reasonForVisit: '',
      visitType: 'new',
      overrideReason: '',
      slotId: '',
      appointmentStart: undefined,
      appointmentEnd: undefined,
    });
    setShowOverride(false);
    setManualOverrideTime(null);
    setSlotOptions([]);
    setSlotsError(null);
    setSubmitError(null);
    setFollowupIdentityHint(null);
    setCheckingFollowupIdentity(false);
    setIsDatePickerOpen(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (isSubmitting) {
      return;
    }

    const parsedAge = Number.parseInt(formData.patientAge.trim(), 10);

    if (!/^[0-9]{10}$/.test(formData.patientPhone)) {
      setSubmitError('Enter a 10-digit patient phone number without a country code.');
      return;
    }

    if (
      !formData.patientName ||
      !formData.patientPhone ||
      !formData.reasonForVisit ||
      !formData.patientAge.trim()
    ) {
      alert('Please fill in all required fields');
      return;
    }

    if (Number.isNaN(parsedAge) || parsedAge < 0 || parsedAge > 130) {
      alert('Patient age must be a valid number between 0 and 130.');
      return;
    }

    if (formData.patientDateOfBirth) {
      const dobDate = new Date(formData.patientDateOfBirth);
      if (Number.isNaN(dobDate.getTime())) {
        alert('Patient DOB must be a valid date.');
        return;
      }

      const today = new Date();
      if (dobDate > today) {
        alert('Patient DOB cannot be in the future.');
        return;
      }
    }

    if (!formData.appointmentDate || !effectiveAppointmentTime) {
      alert('Please select date and time.');
      return;
    }

    const clinicToday = getCurrentClinicDate(clinicTimezone);
    setTodayIsoDate(clinicToday);
    if (!clinicToday) {
      setSubmitError('The clinic date is unavailable. Refresh the page and try again.');
      return;
    }
    if (formData.appointmentDate < clinicToday) {
      setSubmitError('Appointment date cannot be in the past. Choose today or a future date.');
      return;
    }

    if (
      formData.visitType === 'follow_up' &&
      !formData.patientDateOfBirth &&
      followupIdentityHint
    ) {
      alert(followupIdentityHint);
      return;
    }

    if (!showOverride && !formData.slotId) {
      alert('Please select a slot-backed time from available slots.');
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await onCreateAppointment({
        ...formData,
        // A manual time must never be submitted with a retained slot ID/start/end,
        // otherwise slot-backed booking would silently override the manual input.
        ...(showOverride
          ? {
              appointmentTime: effectiveAppointmentTime,
              slotId: undefined,
              appointmentStart: undefined,
              appointmentEnd: undefined,
            }
          : { overrideReason: undefined }),
        patientAge: String(parsedAge),
        ...(formData.patientDateOfBirth ? { patientDateOfBirth: formData.patientDateOfBirth } : {}),
      });
      resetForm();
      onClose();
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : 'The appointment could not be created. Please try again.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const openDatePicker = () => {
    const clinicToday = getCurrentClinicDate(clinicTimezone);
    setTodayIsoDate(clinicToday);
    if (!clinicToday) {
      setSubmitError('The clinic date is unavailable. Refresh the page and try again.');
      return;
    }
    const selectedDate =
      formData.appointmentDate >= clinicToday
        ? parseIsoDate(formData.appointmentDate)
        : parseIsoDate(clinicToday);
    if (!selectedDate) {
      return;
    }
    setCalendarMonth(startOfMonth(selectedDate));
    setIsDatePickerOpen(true);
  };

  const handleDateSelection = (isoDate: string, selectedDate: Date) => {
    const clinicToday = getCurrentClinicDate(clinicTimezone);
    setTodayIsoDate(clinicToday);
    if (!clinicToday || isoDate < clinicToday) {
      return;
    }
    setSubmitError(null);
    setFormData((previous) => ({
      ...previous,
      appointmentDate: isoDate,
      slotId: '',
      appointmentTime: '',
      appointmentStart: undefined,
      appointmentEnd: undefined,
    }));
    setCalendarMonth(startOfMonth(selectedDate));
    setIsDatePickerOpen(false);
  };

  const clearDateSelection = () => {
    setFormData((previous) => ({
      ...previous,
      appointmentDate: '',
      slotId: '',
      appointmentTime: '',
      appointmentStart: undefined,
      appointmentEnd: undefined,
    }));
    setIsDatePickerOpen(false);
  };

  const pickTodayDate = () => {
    const clinicToday = getCurrentClinicDate(clinicTimezone);
    const today = clinicToday ? parseIsoDate(clinicToday) : null;
    if (clinicToday && today) {
      handleDateSelection(clinicToday, today);
    }
  };

  const canViewPreviousMonth = Boolean(
    todayIsoDate && formatIsoDate(calendarMonth).slice(0, 7) > todayIsoDate.slice(0, 7),
  );

  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, isOpen, () => {
    if (isDatePickerOpen) {
      setIsDatePickerOpen(false);
      datePickerRef.current?.querySelector('button')?.focus({ preventScroll: true });
    } else if (!isSubmitting) {
      onClose();
    }
  }, returnFocusRef);

  if (!isOpen) return null;

  if (referenceDataStatus !== 'ready') {
    const hasReferenceError = referenceDataStatus === 'error';
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain bg-black/50 p-2 sm:p-4">
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="manual-appointment-title"
          tabIndex={-1}
          className="max-h-[calc(100dvh-1rem)] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-4 shadow-xl sm:max-h-[calc(100dvh-2rem)] sm:p-6"
        >
          <div className="mb-6">
            <h2 id="manual-appointment-title" className="text-xl font-bold text-slate-900">
              New manual appointment
            </h2>
            <p className="text-pretty text-sm text-slate-500">
              Create an appointment outside the normal booking flow.
            </p>
          </div>

          {hasReferenceError ? (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-4 text-sm text-red-800"
            >
              <p className="font-bold">Doctors and services could not be loaded.</p>
              <p className="mt-1">{referenceDataError ?? 'Please try again.'}</p>
            </div>
          ) : (
            <div
              role="status"
              className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-sm font-semibold text-slate-600"
            >
              Loading doctors and services…
            </div>
          )}

          <div className="mt-6 flex justify-end gap-3">
            {hasReferenceError && onRetryReferenceData ? (
              <button
                type="button"
                onClick={onRetryReferenceData}
                className="rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-800"
              >
                Try again
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain bg-black/50 p-2 sm:p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="manual-appointment-title"
        tabIndex={-1}
        className="flex max-h-[calc(100dvh-1rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-xl sm:max-h-[calc(100dvh-2rem)]"
      >
        <div className="shrink-0 border-b border-slate-100 px-4 py-4 sm:px-6 sm:py-5">
          <h2 id="manual-appointment-title" className="text-xl font-bold text-slate-900">
            New manual appointment
          </h2>
          <p className="text-pretty text-sm text-slate-500">
            Create an appointment outside the normal booking flow.
          </p>
        </div>

        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
            <div>
              <label htmlFor="manual-patient-name" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-600">
                Patient name *
              </label>
              <input
                id="manual-patient-name"
                type="text"
                value={formData.patientName}
                onChange={(e) => setFormData({ ...formData, patientName: e.target.value })}
                placeholder="Enter patient name"
                className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                required
              />
            </div>

            <div>
              <label
                htmlFor="manual-patient-phone"
                className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500"
              >
                Patient phone *
              </label>
              <DigitsInput
                id="manual-patient-phone"
                value={formData.patientPhone}
                onValueChange={(value) => setFormData({ ...formData, patientPhone: value })}
                placeholder="9876543210"
                minLength={10}
                maxLength={10}
                autoComplete="tel-national"
                aria-describedby="manual-patient-phone-help"
                className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                required
              />
              <p id="manual-patient-phone-help" className="mt-1.5 text-xs text-slate-500">
                Enter 10 digits without a country code.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="manual-patient-age" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-600">
                  Patient age *
                </label>
                <DigitsInput
                  id="manual-patient-age"
                  min={0}
                  max={130}
                  value={formData.patientAge}
                  onValueChange={(value) => setFormData({ ...formData, patientAge: value })}
                  placeholder="e.g. 38"
                  className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                  required
                />
              </div>

              <div>
                <label htmlFor="manual-patient-dob" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-600">
                  Patient DOB (optional)
                </label>
                <input
                  id="manual-patient-dob"
                  type="date"
                  value={formData.patientDateOfBirth}
                  onChange={(e) => setFormData({ ...formData, patientDateOfBirth: e.target.value })}
                  className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                  max={todayIsoDate ?? undefined}
                />
                {formData.visitType === 'follow_up' &&
                  !formData.patientDateOfBirth &&
                  checkingFollowupIdentity && (
                    <p className="mt-1 text-xs font-semibold text-slate-500">
                      Checking follow-up patient match...
                    </p>
                  )}
                {formData.visitType === 'follow_up' &&
                  !formData.patientDateOfBirth &&
                  followupIdentityHint && (
                    <p className="mt-1 text-xs font-semibold text-amber-700">
                      {followupIdentityHint}
                    </p>
                  )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="manual-appointment-doctor" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-600">
                  Doctor *
                </label>
                <select
                  id="manual-appointment-doctor"
                  value={formData.doctorId}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      doctorId: e.target.value,
                      slotId: '',
                      appointmentTime: '',
                      appointmentStart: undefined,
                      appointmentEnd: undefined,
                    })
                  }
                  className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                  required
                >
                  {availableDoctors.map((doctor) => (
                    <option key={doctor.id} value={doctor.id}>
                      {formatDoctorName(doctor.name)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="manual-appointment-service" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-600">
                  Service *
                </label>
                <select
                  id="manual-appointment-service"
                  value={formData.serviceId}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      serviceId: e.target.value,
                      slotId: '',
                      appointmentTime: '',
                      appointmentStart: undefined,
                      appointmentEnd: undefined,
                    })
                  }
                  className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                  required
                >
                  {serviceOptionsForDoctor.map((service) => (
                    <option key={service.id} value={service.id}>
                      {service.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p id="manual-appointment-date-label" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-600">
                  Date *
                </p>
                <div className="relative" ref={datePickerRef}>
                  <button
                    type="button"
                    disabled={!todayIsoDate}
                    onClick={() => {
                      if (isDatePickerOpen) {
                        setIsDatePickerOpen(false);
                        return;
                      }
                      openDatePicker();
                    }}
                    aria-haspopup="dialog"
                    aria-expanded={isDatePickerOpen}
                    aria-describedby="manual-appointment-date-label"
                    className="flex w-full items-center justify-between rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                  >
                    <span>
                      {formData.appointmentDate
                        ? formatDisplayDate(formData.appointmentDate)
                        : todayIsoDate
                          ? 'Select date'
                          : 'Clinic date unavailable'}
                    </span>
                    <span aria-hidden="true" className="text-base leading-none text-slate-400">
                      ▾
                    </span>
                  </button>
                  {isDatePickerOpen && (
                    <div className="absolute left-0 z-30 mt-2 w-[min(18rem,calc(100vw-3rem))] rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
                      <div className="mb-3 flex items-center justify-between">
                        <button
                          type="button"
                          disabled={!canViewPreviousMonth}
                          onClick={() => {
                            if (canViewPreviousMonth) {
                              setCalendarMonth((previous) => addMonths(previous, -1));
                            }
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-300"
                          aria-label="Previous month"
                        >
                          ←
                        </button>
                        <p className="text-sm font-bold text-slate-900">
                          {monthLabel(calendarMonth)}
                        </p>
                        <button
                          type="button"
                          onClick={() => setCalendarMonth((previous) => addMonths(previous, 1))}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100"
                          aria-label="Next month"
                        >
                          →
                        </button>
                      </div>

                      <div className="mb-1 grid grid-cols-7 gap-1 text-center text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        {WEEKDAY_LABELS.map((label) => (
                          <span key={label}>{label}</span>
                        ))}
                      </div>

                      <div className="grid grid-cols-7 gap-1">
                        {calendarDays.map((day) => {
                          const isSelected = day.isoDate === formData.appointmentDate;
                          const isToday = day.isoDate === todayIsoDate;
                          const isSunday = day.date.getDay() === 0;
                          const holidayReason = holidayByDate.get(day.isoDate);
                          const isHoliday = Boolean(holidayReason);
                          const isPastDate = !todayIsoDate || day.isoDate < todayIsoDate;

                          let styleClass = day.inCurrentMonth
                            ? 'text-slate-700 hover:bg-slate-100'
                            : 'text-slate-300 hover:bg-slate-50';

                          if (isSunday && day.inCurrentMonth) {
                            styleClass = 'bg-rose-50 text-rose-700 hover:bg-rose-100';
                          }
                          if (isHoliday) {
                            styleClass = 'bg-amber-100 text-amber-900 hover:bg-amber-200';
                          }
                          if (isSelected) {
                            styleClass = 'bg-brand-700 text-white shadow-sm hover:bg-brand-800';
                          } else if (isToday) {
                            styleClass = `${styleClass} ring-1 ring-brand-300`;
                          }

                          const title = [
                            isHoliday ? holidayReason : null,
                            isSunday ? 'Sunday' : null,
                            isPastDate ? 'Past date unavailable' : null,
                          ]
                            .filter(Boolean)
                            .join(' · ');

                          return (
                            <button
                              key={day.isoDate}
                              type="button"
                              disabled={isPastDate}
                              aria-label={`${isPastDate ? 'Unavailable' : 'Select'} ${day.isoDate}`}
                              aria-current={isToday ? 'date' : undefined}
                              aria-pressed={isSelected}
                              title={title || undefined}
                              onClick={() => handleDateSelection(day.isoDate, day.date)}
                              className={`flex h-8 w-8 items-center justify-center rounded-md text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${styleClass}`}
                            >
                              {day.date.getDate()}
                            </button>
                          );
                        })}
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-500">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-3 w-3 rounded-sm bg-amber-100 ring-1 ring-amber-200" />
                          Holiday
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-3 w-3 rounded-sm bg-rose-50 ring-1 ring-rose-200" />
                          Sunday
                        </span>
                      </div>

                      <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2">
                        <button
                          type="button"
                          onClick={clearDateSelection}
                          className="text-xs font-bold text-slate-500 hover:text-slate-700"
                        >
                          Clear
                        </button>
                        <button
                          type="button"
                          disabled={!todayIsoDate}
                          onClick={pickTodayDate}
                          className="text-xs font-bold text-brand-700 hover:text-brand-800 disabled:cursor-not-allowed disabled:text-slate-300"
                        >
                          Today
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="manual-appointment-slot"
                  className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500"
                >
                  Time *
                </label>
                <select
                  id="manual-appointment-slot"
                  value={formData.slotId ?? ''}
                  onChange={(e) => {
                    const selected = slotOptions.find((slot) => slot.slotId === e.target.value);
                    if (!selected) {
                      setFormData((previous) => ({
                        ...previous,
                        slotId: '',
                        appointmentTime: '',
                        appointmentStart: undefined,
                        appointmentEnd: undefined,
                      }));
                      return;
                    }
                    setFormData((previous) => ({
                      ...previous,
                      slotId: selected.slotId,
                      appointmentTime: extractTime(selected.appointmentStart),
                      appointmentStart: selected.appointmentStart,
                      appointmentEnd: selected.appointmentEnd,
                    }));
                  }}
                  className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                  required={!showOverride}
                  disabled={slotsLoading || (!showOverride && slotOptions.length === 0)}
                >
                  <option value="">
                    {slotsLoading
                      ? 'Loading slots...'
                      : slotOptions.length === 0
                        ? 'No open slots available'
                        : 'Select time from open slots'}
                  </option>
                  {slotOptions.map((slot) => (
                    <option key={slot.slotId} value={slot.slotId}>
                      {slot.label} ({slot.availableCount} left)
                    </option>
                  ))}
                </select>
                {slotsError && <p className="mt-1 text-xs text-red-600">{slotsError}</p>}
                {!slotsError && selectedSlot && (
                  <p className="mt-1 text-xs text-slate-500">
                    Slot ends at {formatSlotLabel(selectedSlot.appointmentEnd)}
                  </p>
                )}
                {!showOverride && slotOptions.length === 0 && !slotsLoading && !slotsError && (
                  <p className="mt-1 text-xs text-amber-700">
                    No open DB slots for this doctor/service/date. Enable override only if needed.
                  </p>
                )}
                {showOverride && (
                  <div className="mt-2">
                    <label
                      htmlFor="manual-appointment-override-time"
                      className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500"
                    >
                      Manual override time *
                    </label>
                    <input
                      id="manual-appointment-override-time"
                      type="time"
                      value={effectiveAppointmentTime}
                      onChange={(e) => setManualOverrideTime(e.target.value)}
                      className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                      required={showOverride}
                    />
                  </div>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="manual-appointment-reason" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-600">
                Reason for visit *
              </label>
              <textarea
                id="manual-appointment-reason"
                value={formData.reasonForVisit}
                onChange={(e) => setFormData({ ...formData, reasonForVisit: e.target.value })}
                placeholder="Describe the reason for visit"
                className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                rows={3}
                required
              />
            </div>

            <fieldset>
              <legend className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                Visit type
              </legend>
              <div className="flex gap-4">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    name="visitType"
                    value="new"
                    checked={formData.visitType === 'new'}
                    onChange={(e) =>
                      setFormData({ ...formData, visitType: e.target.value as 'new' | 'follow_up' })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
                  />
                  <span className="text-sm font-semibold text-slate-900">New patient</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    name="visitType"
                    value="follow_up"
                    checked={formData.visitType === 'follow_up'}
                    onChange={(e) =>
                      setFormData({ ...formData, visitType: e.target.value as 'new' | 'follow_up' })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
                  />
                  <span className="text-sm font-semibold text-slate-900">Follow-up</span>
                </label>
              </div>
            </fieldset>

            {isAdmin && (
              <div>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={showOverride}
                    onChange={(e) => setShowOverride(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
                  />
                  <span className="text-sm font-semibold text-slate-900">
                    Override clinic hours
                  </span>
                </label>

                {showOverride && (
                  <div className="mt-2">
                    <label htmlFor="manual-appointment-override-reason" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-600">
                      Override reason *
                    </label>
                    <input
                      id="manual-appointment-override-reason"
                      type="text"
                      value={formData.overrideReason}
                      onChange={(e) => setFormData({ ...formData, overrideReason: e.target.value })}
                      placeholder="Explain why this appointment is outside normal hours"
                      className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                      required={showOverride}
                    />
                  </div>
                )}
              </div>
            )}

            {submitError ? (
              <p
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700"
              >
                {submitError}
              </p>
            ) : null}
          </div>

          <div className="flex shrink-0 gap-2 border-t border-slate-100 bg-white px-4 py-4 sm:px-6">
            <button
              type="submit"
              disabled={
                isSubmitting || (!showOverride && (!formData.slotId || slotOptions.length === 0))
              }
              className="flex-1 rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? 'Creating appointment…' : 'Create appointment'}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-100"
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
