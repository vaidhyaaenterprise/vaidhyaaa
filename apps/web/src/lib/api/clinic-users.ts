import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/api/client';

export type ClinicUserRow = {
  id: string;
  clinic_id: string;
  user_id: string;
  role: 'clinic_admin' | 'doctor';
  doctor_id: string | null;
  notification_phone: string | null;
  active: boolean;
  doctor?: {
    qualification: string | null;
    service_name: string | null;
  } | null;
  user: {
    id: string;
    name: string | null;
    email: string | null;
    phone: string | null;
    username: string | null;
    active: boolean;
  };
};

export async function fetchClinicUsers(clinicId: string, signal?: AbortSignal) {
  const data = await apiGet<{
    users: ClinicUserRow[];
    clinic_login_number?: string | number | null;
    doctor_login_limit?: number | null;
  }>(`/v1/clinics/${clinicId}/users`, signal);
  return data;
}

export type CreateClinicUserLoginPayload = {
  role: 'clinic_admin' | 'doctor';
  login_name: string;
  password: string;
  doctor_id?: string;
  phone?: string;
};

export type UpdateClinicUserLoginPayload = {
  login_name?: string;
  password?: string;
  phone?: string;
};

export type ClinicUserLoginMutationResult = {
  notification_phone: string | null;
  user: {
    id: string;
    name: string | null;
    username: string | null;
    active: boolean;
  };
  membership: unknown;
};

export async function createClinicUserLogin(
  clinicId: string,
  payload: CreateClinicUserLoginPayload,
) {
  const data = await apiPost<ClinicUserLoginMutationResult>(
    `/v1/clinics/${clinicId}/users`,
    payload,
  );
  return data;
}

export async function updateClinicUserLogin(
  clinicId: string,
  clinicUserId: string,
  payload: UpdateClinicUserLoginPayload,
) {
  return apiPatch<ClinicUserLoginMutationResult>(
    `/v1/clinics/${clinicId}/users/${clinicUserId}`,
    payload,
  );
}

export async function deleteClinicUserLogin(clinicId: string, clinicUserId: string) {
  return apiDelete<{
    revoked: true;
    clinic_user_id: string;
    credentials_revoked: boolean;
  }>(`/v1/clinics/${clinicId}/users/${clinicUserId}`);
}

export async function disableClinicUser(clinicId: string, clinicUserId: string) {
  return apiPost<{ membership: unknown }>(`/v1/clinics/${clinicId}/users/${clinicUserId}/disable`);
}

export async function enableClinicUser(clinicId: string, clinicUserId: string) {
  return apiPost<{ membership: unknown }>(`/v1/clinics/${clinicId}/users/${clinicUserId}/enable`);
}
