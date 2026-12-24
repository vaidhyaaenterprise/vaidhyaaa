import type {
  BookingRuleApiRow,
  ClinicHoursApiRow,
  DoctorApiRow,
  DoctorScheduleApiRow,
  DoctorServiceApiRow,
  ServiceApiRow,
} from '@/lib/api/clinic-clinical';
import type { ClinicSetupGuideStatus } from '@/lib/api/clinic-settings';

export type ClinicSetupStepId = 'doctors' | 'hours' | 'schedules' | 'booking';
export type ClinicSetupProgress = {
  steps: Array<{
    id: ClinicSetupStepId;
    title: string;
    description: string;
    href: string;
    complete: boolean;
  }>;
  complete: boolean;
  /** The first-use guide stays complete after the live configuration later changes. */
  guidanceComplete: boolean;
  completedCount: number;
};
type EffectiveWindow = { effective_from?: string | null; effective_to?: string | null };
export type ClinicSetupSnapshot = {
  doctors: readonly DoctorApiRow[];
  services: readonly ServiceApiRow[];
  mappings: readonly DoctorServiceApiRow[];
  hours: readonly ClinicHoursApiRow[];
  schedules: readonly DoctorScheduleApiRow[];
  rules: readonly (BookingRuleApiRow & EffectiveWindow)[];
};

const STEPS: Array<{ id: ClinicSetupStepId; title: string; description: string }> = [
  {
    id: 'doctors',
    title: 'Add a doctor',
    description: 'Add a doctor and assign the service they provide.',
  },
  {
    id: 'hours',
    title: 'Set clinic hours',
    description: 'Choose the days and times your clinic is open.',
  },
  {
    id: 'schedules',
    title: 'Set doctor schedules',
    description: 'Save doctor working hours within your clinic hours.',
  },
  {
    id: 'booking',
    title: 'Set booking rules',
    description: 'Review and save the slot duration and patient capacity.',
  },
];

function calendarDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date
    ? date
    : null;
}

function isCurrentOrFuture(window: EffectiveWindow, today: string): boolean {
  const from = calendarDate(window.effective_from);
  const to = calendarDate(window.effective_to);
  if ((window.effective_from && !from) || (window.effective_to && !to)) return false;
  return (!to || to >= today) && (!from || !to || from <= to);
}

function timeValue(value: string): number | null {
  const match = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/.exec(value);
  if (!match) return null;
  const hour = Number(match[1]),
    minute = Number(match[2]),
    second = Number(match[3] ?? 0);
  return hour <= 23 && minute <= 59 && second <= 59 ? hour * 3600 + minute * 60 + second : null;
}

function validHours(window: {
  day_of_week: number;
  start_time: string;
  end_time: string;
  active: boolean;
}): boolean {
  const start = timeValue(window.start_time),
    end = timeValue(window.end_time);
  return (
    window.active &&
    Number.isInteger(window.day_of_week) &&
    window.day_of_week >= 0 &&
    window.day_of_week <= 6 &&
    start !== null &&
    end !== null &&
    start < end
  );
}

function overlapsHours(
  schedule: DoctorScheduleApiRow,
  hours: readonly ClinicHoursApiRow[],
): boolean {
  return hours.some(
    (hour) =>
      hour.day_of_week === schedule.day_of_week &&
      timeValue(hour.start_time)! < timeValue(schedule.end_time)! &&
      timeValue(schedule.start_time)! < timeValue(hour.end_time)!,
  );
}

function overlapsDates(left: EffectiveWindow, right: EffectiveWindow, today: string): boolean {
  const from = [today, calendarDate(left.effective_from), calendarDate(right.effective_from)]
    .filter((date): date is string => Boolean(date))
    .sort()
    .at(-1)!;
  const to = [calendarDate(left.effective_to), calendarDate(right.effective_to)]
    .filter((date): date is string => Boolean(date))
    .sort()[0];
  return !to || from <= to;
}

/** Saved setup guidance only; the availability API determines bookable slots. */
export function computeClinicSetupProgress(
  input: ClinicSetupSnapshot,
  today: string,
  guide: ClinicSetupGuideStatus = { completed_once: false, booking_rules_confirmed: false },
): ClinicSetupProgress {
  const doctors = new Set(input.doctors.filter((row) => row.active).map((row) => row.id));
  const services = new Set(input.services.filter((row) => row.active).map((row) => row.id));
  const pairs = input.mappings.filter(
    (row) => row.active && doctors.has(row.doctor_id) && services.has(row.clinic_service_id),
  );
  const hours = input.hours.filter(validHours);
  const pairSchedules = pairs.map((pair) => ({
    pair,
    schedules: input.schedules.filter(
      (schedule) =>
        schedule.doctor_id === pair.doctor_id &&
        (!schedule.doctor_service_id || schedule.doctor_service_id === pair.id) &&
        validHours(schedule) &&
        isCurrentOrFuture(schedule, today) &&
        overlapsHours(schedule, hours),
    ),
  }));
  const hasBookingRules = pairSchedules.some(({ pair, schedules }) =>
    input.rules.some(
      (rule) =>
        rule.active &&
        rule.doctor_id === pair.doctor_id &&
        rule.clinic_service_id === pair.clinic_service_id &&
        Number.isInteger(rule.slot_duration_minutes) &&
        rule.slot_duration_minutes >= 15 &&
        Number.isInteger(rule.capacity_per_slot) &&
        rule.capacity_per_slot >= 1 &&
        isCurrentOrFuture(rule, today) &&
        schedules.some((schedule) => overlapsDates(schedule, rule, today)),
    ),
  );
  const completion: Record<ClinicSetupStepId, boolean> = {
    doctors: pairs.length > 0,
    hours: hours.length > 0,
    schedules: pairSchedules.some(({ schedules }) => schedules.length > 0),
    booking: hasBookingRules && guide.booking_rules_confirmed,
  };
  const steps = STEPS.map((step) => ({
    ...step,
    href: `/clinic-setup?section=${step.id}`,
    complete: completion[step.id],
  }));
  const completedCount = steps.filter((step) => step.complete).length;
  const complete = completedCount === steps.length;
  return {
    steps,
    completedCount,
    complete,
    guidanceComplete: guide.completed_once || complete,
  };
}
