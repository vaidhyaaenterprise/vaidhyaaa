import { apiGet, apiPost, apiRequest } from '@/lib/api/client';

export type DoctorActivityEntry = {
  id: string;
  action: string;
  summary: string;
  source: 'automatic' | 'manual';
  occurredAt: string;
};

export type DoctorActivityQuery = {
  from?: string;
  to?: string;
  order?: 'desc' | 'asc';
  cursor?: string;
};

export type DoctorActivityPage = {
  entries: DoctorActivityEntry[];
  nextCursor: string | null;
  timezone: string;
  earliestDate: string;
  todayDate: string;
};

export function fetchDoctorActivity(
  clinicId: string,
  query: DoctorActivityQuery = {},
  signal?: AbortSignal,
) {
  const params = new URLSearchParams();
  for (const key of ['from', 'to', 'order', 'cursor'] as const) {
    if (query[key]) params.set(key, query[key]);
  }
  const search = params.toString();
  return apiGet<DoctorActivityPage>(
    `/v1/clinics/${clinicId}/doctor-activity${search ? `?${search}` : ''}`,
    signal,
  );
}

export function addDoctorActivity(clinicId: string, summary: string) {
  return apiPost<DoctorActivityEntry>(`/v1/clinics/${clinicId}/doctor-activity`, { summary });
}

export type DoctorPortalEvent =
  | {
      event:
        | 'consultation_started'
        | 'consultation_skipped'
        | 'consultation_draft_saved'
        | 'appointment_viewed'
        | 'patient_history_viewed';
      target_id: string;
    }
  | {
      event: 'portal_page_viewed';
      page: 'today' | 'activity' | 'analytics' | 'history' | 'settings';
    }
  | { event: 'portal_signed_out' };

export async function recordDoctorPortalEvent(
  clinicId: string,
  input: DoctorPortalEvent,
  signal?: AbortSignal,
): Promise<void> {
  await apiRequest(`/v1/clinics/${clinicId}/doctor-activity/events`, {
    method: 'POST',
    body: JSON.stringify(input),
    ...(signal ? { signal } : {}),
  });
}
