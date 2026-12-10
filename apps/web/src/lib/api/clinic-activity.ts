import { apiGet, apiRequest } from '@/lib/api/client';
import type {
  DoctorActivityEntry,
  DoctorActivityPage,
  DoctorActivityQuery,
} from './doctor-activity';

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

export type ClinicPortalEvent = { event: 'portal_signed_out' };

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
