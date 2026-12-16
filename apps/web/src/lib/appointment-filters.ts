import type {
  Appointment,
  AppointmentActionRequest,
  AppointmentActivity,
} from '@/components/pages/appointments/types';

export const APPOINTMENT_ACTIVITY_RETENTION_DAYS = 3;

/** One final change per appointment, never per patient name or shared phone number. */
export function latestAppointmentActivities<T extends AppointmentActivity>(
  activities: readonly T[],
): T[] {
  const byAppointment = new Map<string, T>();
  const timestamp = (activity: T) => {
    const value = Date.parse(activity.occurredAt);
    return Number.isFinite(value) ? value : Number.NEGATIVE_INFINITY;
  };
  const compare = (left: T, right: T) => {
    const leftTime = timestamp(left);
    const rightTime = timestamp(right);
    return leftTime === rightTime ? right.id.localeCompare(left.id) : leftTime > rightTime ? -1 : 1;
  };
  for (const activity of activities) {
    const current = byAppointment.get(activity.appointmentId);
    if (!current || compare(activity, current) < 0)
      byAppointment.set(activity.appointmentId, activity);
  }
  return [...byAppointment.values()].sort(compare);
}

function shiftIsoDate(date: string, days: number): string {
  const match = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return date;
  }

  const shifted = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days),
  );
  return shifted.toISOString().slice(0, 10);
}

export function exactTimeInputValue(value: string): string {
  const match = value.match(/^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
  return match ? `${match[1]}:${match[2]}` : '';
}

export function getRequestedRescheduleSlot(request: AppointmentActionRequest) {
  return {
    date: request.requestedSlotDate || request.requestedDate,
    time:
      exactTimeInputValue(request.requestedSlotTime ?? '') ||
      exactTimeInputValue(request.requestedTime),
  };
}

export function groupAppointmentActionRequests(
  requests: readonly AppointmentActionRequest[],
  clinicNow: { date: string; time: string } | null,
  selectedDate: string,
) {
  const pending: AppointmentActionRequest[] = [];
  const missed: Array<{ request: AppointmentActionRequest; start: string }> = [];
  const retentionStart = clinicNow
    ? shiftIsoDate(clinicNow.date, -APPOINTMENT_ACTIVITY_RETENTION_DAYS)
    : '';

  for (const request of requests) {
    if (request.status !== 'pending' && request.status !== 'rejected') continue;
    if (request.actionType === 'reschedule' && clinicNow) {
      const { date, time } = getRequestedRescheduleSlot(request);
      // A date-only request remains actionable through the clinic's requested day.
      const hasPassed =
        date && (date < clinicNow.date || (date === clinicNow.date && time && time <= clinicNow.time));
      if (hasPassed) {
        const matchesFilter = !selectedDate || date === selectedDate;
        const includeOlderPending = date === selectedDate && request.status === 'pending';
        if (matchesFilter && (date >= retentionStart || includeOlderPending)) {
          missed.push({ request, start: `${date}T${time}` });
        }
        continue;
      }
    }
    if (request.status === 'pending') pending.push(request);
  }

  return {
    pending,
    missed: missed.sort((a, b) => b.start.localeCompare(a.start)).map(({ request }) => request),
  };
}

function dateInTimezone(value: Date, timezone: string): string | null {
  if (Number.isNaN(value.getTime())) {
    return null;
  }

  const parts = new Intl.DateTimeFormat('en-CA', {
    calendar: 'gregory',
    numberingSystem: 'latn',
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  const year = values.get('year');
  const month = values.get('month');
  const day = values.get('day');
  return year && month && day ? `${year}-${month}-${day}` : null;
}

function compareAppointmentStart(left: Appointment, right: Appointment): number {
  const byStart = `${left.appointmentDate}T${left.appointmentTime}`.localeCompare(
    `${right.appointmentDate}T${right.appointmentTime}`,
  );
  return byStart || left.id.localeCompare(right.id);
}

function compareAppointmentStartDescending(left: Appointment, right: Appointment): number {
  const byStart = `${right.appointmentDate}T${right.appointmentTime}`.localeCompare(
    `${left.appointmentDate}T${left.appointmentTime}`,
  );
  return byStart || left.id.localeCompare(right.id);
}

/**
 * Pending confirmations are actionable only on or after the clinic's current
 * calendar date. Appointment dates are clinic-local YYYY-MM-DD values, so a
 * lexical comparison avoids accidentally applying the browser's timezone.
 */
export function filterCurrentAndFuturePendingAppointments<T extends Appointment>(
  appointments: readonly T[],
  clinicDate: string,
): T[] {
  return appointments
    .filter(
      (appointment) =>
        appointment.status === 'pending_confirmation' && appointment.appointmentDate >= clinicDate,
    )
    .sort(compareAppointmentStart);
}

/**
 * Past pending confirmations are no longer actionable and belong in missed
 * actions. Most recently missed appointments are returned first.
 */
export function filterMissedPendingAppointments<T extends Appointment>(
  appointments: readonly T[],
  clinicDate: string,
): T[] {
  const retentionStartDate = shiftIsoDate(clinicDate, -APPOINTMENT_ACTIVITY_RETENTION_DAYS);

  return appointments
    .filter(
      (appointment) =>
        appointment.status === 'pending_confirmation' &&
        appointment.appointmentDate < clinicDate &&
        appointment.appointmentDate >= retentionStartDate,
    )
    .sort(compareAppointmentStartDescending);
}

export function filterRecentAppointments<T extends Appointment>(
  appointments: readonly T[],
  clinicDate: string,
): T[] {
  const retentionStartDate = shiftIsoDate(clinicDate, -APPOINTMENT_ACTIVITY_RETENTION_DAYS);

  return appointments.filter(
    (appointment) => appointment.appointmentDate >= retentionStartDate,
  );
}

/**
 * Cancellation history is retained for three clinic-calendar days after the
 * cancellation. Reschedule history is retained through three days after the
 * appointment's latest scheduled date.
 */
export function filterRetainedAppointmentActivities<T extends AppointmentActivity>(
  activities: readonly T[],
  clinicDate: string,
  clinicTimezone: string,
): T[] {
  const retentionStartDate = shiftIsoDate(clinicDate, -APPOINTMENT_ACTIVITY_RETENTION_DAYS);

  return latestAppointmentActivities(activities).filter((activity) => {
    if (activity.actionType === 'reschedule') {
      return activity.appointmentDate >= retentionStartDate;
    }

    const cancellationDate = dateInTimezone(new Date(activity.occurredAt), clinicTimezone);
    return cancellationDate !== null && cancellationDate >= retentionStartDate;
  });
}

/**
 * Confirmed appointments remain upcoming only while their clinic-local date is
 * today or later. They are returned in chronological order.
 */
export function filterCurrentAndFutureConfirmedAppointments<T extends Appointment>(
  appointments: readonly T[],
  clinicDate: string,
): T[] {
  return appointments
    .filter(
      (appointment) =>
        appointment.status === 'confirmed' && appointment.appointmentDate >= clinicDate,
    )
    .sort(compareAppointmentStart);
}
