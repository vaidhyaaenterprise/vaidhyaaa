import { apiGet, apiPatch, apiPost } from '@/lib/api/client';

export type PersonalNotificationPreferences = {
  major_updates_opt_in: boolean;
  whatsapp_phone: string | null;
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

export function updatePersonalNotificationPreferences(clinicId: string, optIn: boolean) {
  return apiPatch<PersonalNotificationPreferences>(
    `/v1/clinics/${clinicId}/notification-preferences`,
    { major_updates_opt_in: optIn },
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

export type AppAnnouncementCategory =
  | 'app_release'
  | 'new_feature'
  | 'policy_change'
  | 'terms_change'
  | 'scheduled_maintenance'
  | 'downtime_notice';
export type AppAnnouncement = {
  id: string;
  category: AppAnnouncementCategory;
  title: string;
  message: string;
  status: string;
  createdAt: string;
};

export function fetchAppAnnouncements(signal?: AbortSignal) {
  return apiGet<{ announcements: AppAnnouncement[] }>('/internal/platform/announcements', signal);
}

export function publishAppAnnouncement(input: {
  category: AppAnnouncementCategory;
  title: string;
  message: string;
}) {
  return apiPost<{ announcement: AppAnnouncement; delivery_status: 'pending'; message: string }>(
    '/internal/platform/announcements',
    input,
  );
}
