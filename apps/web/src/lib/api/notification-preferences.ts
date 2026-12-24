import { apiGet, apiPatch, apiPost } from '@/lib/api/client';

export type PersonalNotificationPreferences = {
  major_updates_opt_in: boolean;
  whatsapp_phone: string | null;
  whatsapp_phone_verified?: boolean;
};

export const APPOINTMENT_NOTIFICATION_EVENTS = [
  'pending_appointment',
  'confirmed_appointment',
  'cancelled_appointment',
  'missed_appointment_actions',
  'visited_appointment',
  'reschedule_cancel_requests',
] as const;

export type AppointmentNotificationEvent = (typeof APPOINTMENT_NOTIFICATION_EVENTS)[number];
export type AppointmentNotificationRecipients = {
  clinic_admin: boolean;
  doctor: boolean;
};
export type AppointmentNotificationMatrix = Record<
  AppointmentNotificationEvent,
  AppointmentNotificationRecipients
>;
export type AppointmentNotificationSettings = {
  appointment_notifications: AppointmentNotificationMatrix;
};

export function fetchPersonalNotificationPreferences(clinicId: string, signal?: AbortSignal) {
  return apiGet<PersonalNotificationPreferences>(
    `/v1/clinics/${clinicId}/notification-preferences`,
    signal,
  );
}

export function fetchAppointmentNotificationSettings(clinicId: string, signal?: AbortSignal) {
  return apiGet<AppointmentNotificationSettings>(
    `/v1/clinics/${clinicId}/notification-preferences/appointments`,
    signal,
  );
}

export function updateAppointmentNotificationSettings(
  clinicId: string,
  appointmentNotifications: AppointmentNotificationMatrix,
) {
  return apiPatch<AppointmentNotificationSettings>(
    `/v1/clinics/${clinicId}/notification-preferences/appointments`,
    { appointment_notifications: appointmentNotifications },
  );
}

export function requestPhoneVerification(phone: string) {
  return apiPost<{ challenge_id: string; expires_at: string }>('/v1/auth/phone/request', { phone });
}
export function verifyPhoneVerification(challengeId: string, otp: string) {
  return apiPost<{ verified: true; phone: string }>('/v1/auth/phone/verify', {
    challenge_id: challengeId,
    otp,
  });
}
