import { z } from 'zod';

export const NOTIFICATION_EVENT_STATUSES = [
  'pending',
  'processing',
  'sent',
  'failed',
  'cancelled',
  'uncertain',
] as const;

export const NOTIFICATION_CHANNELS = ['whatsapp', 'sms', 'email', 'dashboard'] as const;

export const APPOINTMENT_REMINDER_HOURS = 3;
export const APPOINTMENT_REMINDER_WINDOW_MS = APPOINTMENT_REMINDER_HOURS * 60 * 60 * 1000;
export const APPOINTMENT_DAY_BEFORE_REMINDER_HOURS = 24;
export const APPOINTMENT_DAY_BEFORE_REMINDER_WINDOW_MS =
  APPOINTMENT_DAY_BEFORE_REMINDER_HOURS * 60 * 60 * 1000;
// Give the 15-minute scheduler time to recover a missed check near the 24-hour mark.
export const APPOINTMENT_DAY_BEFORE_REMINDER_MIN_LEAD_MS =
  APPOINTMENT_DAY_BEFORE_REMINDER_WINDOW_MS - 30 * 60 * 1000;

export function getDueAppointmentReminderHours(
  appointmentStartUtc: Date,
  appointmentCreatedAt: Date,
  now: Date,
) {
  const start = appointmentStartUtc.getTime();
  const remaining = start - now.getTime();
  if (remaining > 0 && remaining <= APPOINTMENT_REMINDER_WINDOW_MS) {
    return APPOINTMENT_REMINDER_HOURS;
  }
  if (
    remaining >= APPOINTMENT_DAY_BEFORE_REMINDER_MIN_LEAD_MS &&
    remaining <= APPOINTMENT_DAY_BEFORE_REMINDER_WINDOW_MS &&
    start - appointmentCreatedAt.getTime() > APPOINTMENT_DAY_BEFORE_REMINDER_WINDOW_MS
  ) {
    return APPOINTMENT_DAY_BEFORE_REMINDER_HOURS;
  }
  return undefined;
}

export const CLINIC_ACCOUNT_DELETED_EVENT = 'clinic.account.deleted';
export const PLATFORM_OPERATIONS_EMAIL = 'vaidhyaaenterprise@gmail.com';

export const NOTIFICATION_RECIPIENT_TYPES = [
  'patient',
  'clinic_admin',
  'doctor',
  'platform_admin',
] as const;

/** Platform convention for notification_events.event_type values. */
export const NOTIFICATION_EVENT_TYPES = [
  'appointment.created',
  'appointment.pending_confirmation',
  'appointment.confirmed',
  'appointment.cancelled',
  'appointment.rescheduled',
  'appointment.reschedule_rejected',
  'appointment.visited',
  'appointment.missed_action',
  'appointment.reminder',
  'staff.pending_appointment',
  'staff.action_request',
  'staff.callback_request',
  'staff.emergency_alert',
  'patient.otp',
  'clinic.daily_digest',
  CLINIC_ACCOUNT_DELETED_EVENT,
  'clinic.user_management_updated',
  'clinic.agent_number_requested',
  'clinic.agent_number_assigned',
  'app.major_update',
  'portal.major_update',
] as const;

export const notificationEventStatusSchema = z.enum(NOTIFICATION_EVENT_STATUSES);
export const notificationChannelSchema = z.enum(NOTIFICATION_CHANNELS);
export const notificationRecipientTypeSchema = z.enum(NOTIFICATION_RECIPIENT_TYPES);
export const notificationEventTypeSchema = z.enum(NOTIFICATION_EVENT_TYPES);

export type NotificationEventStatus = z.infer<typeof notificationEventStatusSchema>;
export type NotificationChannel = z.infer<typeof notificationChannelSchema>;
export type NotificationRecipientType = z.infer<typeof notificationRecipientTypeSchema>;
export type NotificationEventType = z.infer<typeof notificationEventTypeSchema>;
