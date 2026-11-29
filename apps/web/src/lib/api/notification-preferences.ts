import { apiGet, apiPatch, apiPost } from '@/lib/api/client';

export type PersonalNotificationPreferences = {
  major_updates_opt_in: boolean;
  whatsapp_phone: string | null;
};

export function fetchPersonalNotificationPreferences(clinicId: string, signal?: AbortSignal) {
  return apiGet<PersonalNotificationPreferences>(
    `/clinics/${clinicId}/notification-preferences`,
    signal,
  );
}

export function updatePersonalNotificationPreferences(clinicId: string, optIn: boolean) {
  return apiPatch<PersonalNotificationPreferences>(
    `/clinics/${clinicId}/notification-preferences`,
    { major_updates_opt_in: optIn },
  );
}

export function requestPhoneVerification(phone: string) {
  return apiPost<{ challenge_id: string; expires_at: string }>('/auth/phone/request', { phone });
}
export function verifyPhoneVerification(challengeId: string, otp: string) {
  return apiPost<{ verified: true; phone: string }>('/auth/phone/verify', {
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
