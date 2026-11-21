import { apiGet, apiPost, apiRequest } from '@/lib/api/client';
import type {
  DoctorActivityEntry,
  DoctorActivityPage,
  DoctorActivityQuery,
} from './doctor-activity';
import type { PortalTabId } from '@/lib/navigation';

export type ClinicActivityEntry = DoctorActivityEntry & {
  actorRole: 'doctor' | 'clinic_admin';
  actorName: string;
  doctorId: string | null;
};

export type ClinicActivityQuery = DoctorActivityQuery & {
  doctor_id?: string;
  actor_role?: 'clinic_admin';
};

export type ClinicActivityPage = Omit<DoctorActivityPage, 'entries'> & {
  entries: ClinicActivityEntry[];
  doctors: Array<{ id: string; name: string }>;
};

export function fetchClinicActivity(
  clinicId: string,
  query: ClinicActivityQuery = {},
  signal?: AbortSignal,
) {
  const params = new URLSearchParams();
  for (const key of ['doctor_id', 'actor_role', 'from', 'to', 'order', 'cursor'] as const) {
    if (query[key]) params.set(key, query[key]);
  }
  const search = params.toString();
  return apiGet<ClinicActivityPage>(
    `/v1/clinics/${clinicId}/activity-log${search ? `?${search}` : ''}`,
    signal,
  );
}

export function addClinicActivity(clinicId: string, summary: string) {
  return apiPost<ClinicActivityEntry>(`/v1/clinics/${clinicId}/activity-log`, { summary });
}

export type ClinicPortalEvent =
  | { event: 'portal_page_viewed'; page: PortalTabId }
  | { event: 'portal_signed_out' }
  | { event: 'inbox_item_viewed' }
  | { event: 'patient_history_viewed' | 'call_viewed'; target_id: string };

export async function recordAdminPortalEvent(
  clinicId: string,
  input: ClinicPortalEvent,
  signal?: AbortSignal,
): Promise<void> {
  await apiRequest(`/v1/clinics/${clinicId}/activity-log/events`, {
    method: 'POST',
    body: JSON.stringify(input),
    ...(signal ? { signal } : {}),
  });
}
