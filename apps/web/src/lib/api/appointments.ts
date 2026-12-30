import type { DashboardAppointmentsResponse, EditableAppointmentStatus } from '@vaidya/shared';

import { apiGet, apiPatch, apiPost } from '@/lib/api/client';

export type { EditableAppointmentStatus } from '@vaidya/shared';

export type AppointmentApiRow = {
  id: string;
  patient_name: string;
  patient_phone: string | null;
  patient_age?: number | null;
  patient_gender?: string | null;
  doctor_id: string;
  doctor_name: string;
  clinic_service_id: string;
  service_name: string;
  appointment_start: string;
  appointment_end: string;
  reason_for_visit: string;
  visit_type: 'new' | 'follow_up';
  routing_source: string | null;
  source: 'agent' | 'manual';
  status: string;
  created_at: string;
  has_history: boolean;
  visit_reason?: string | null;
  examination_notes?: string | null;
  diagnosis?: string | null;
  advice?: string | null;
};

export type AppointmentActionRequestApiRow = {
  id: string;
  appointment_id: string;
  patient_name: string;
  doctor_id: string;
  doctor_name: string;
  clinic_service_id: string;
  service_name: string;
  requested_date: string | null;
  requested_time_preference: string | null;
  requested_new_slot_id: string | null;
  appointment_start?: string;
  appointment_end?: string;
  requested_appointment_start?: string | null;
  requested_appointment_end?: string | null;
  reason: string | null;
  action_type: 'cancel' | 'reschedule';
  status: string;
};

export type AppointmentActivityApiRow = {
  id: string;
  appointment_id: string;
  patient_name: string;
  patient_phone: string | null;
  doctor_id: string;
  doctor_name: string;
  clinic_service_id: string;
  service_name: string;
  reason_for_visit: string;
  action_type: 'reschedule' | 'cancel';
  occurred_at: string;
  previous_appointment_start: string | null;
  previous_appointment_end: string | null;
  appointment_start: string;
  appointment_end: string;
};

export type AppointmentAvailableSlotApiRow = {
  slot_id: string;
  doctor_id: string;
  clinic_service_id: string;
  appointment_start: string;
  appointment_end: string;
  available_count: number;
};

export async function fetchAppointments(
  clinicId: string,
  status?: readonly string[],
  signal?: AbortSignal,
  date?: string,
) {
  const params: string[] = [];
  if (status?.length) params.push(`status=${status.join(',')}`);
  if (date) params.push(`date=${encodeURIComponent(date)}`);
  const query = params.length ? `?${params.join('&')}` : '';
  const data = await apiGet<{ appointments: AppointmentApiRow[] }>(
    `/v1/clinics/${clinicId}/appointments${query}`,
    signal,
  );
  return data.appointments;
}

export function fetchDashboardAppointments(clinicId: string, signal?: AbortSignal) {
  return apiGet<DashboardAppointmentsResponse>(
    `/v1/clinics/${clinicId}/appointments/dashboard`,
    signal,
  );
}

export async function fetchAppointmentActionRequests(clinicId: string, signal?: AbortSignal) {
  const data = await apiGet<{ action_requests: AppointmentActionRequestApiRow[] }>(
    `/v1/clinics/${clinicId}/appointments/action-requests?include_missed=true`,
    signal,
  );
  return data.action_requests;
}

export async function fetchAppointmentActivity(clinicId: string, signal?: AbortSignal) {
  const data = await apiGet<{ activities: AppointmentActivityApiRow[] }>(
    `/v1/clinics/${clinicId}/appointments/activity`,
    signal,
  );
  return data.activities;
}

export async function fetchAvailableAppointmentSlots(
  clinicId: string,
  query: {
    doctor_id: string;
    clinic_service_id: string;
    date: string;
  },
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({
    doctor_id: query.doctor_id,
    clinic_service_id: query.clinic_service_id,
    date: query.date,
  });

  const data = await apiGet<{ slots: AppointmentAvailableSlotApiRow[] }>(
    `/v1/clinics/${clinicId}/appointments/available-slots?${params.toString()}`,
    signal,
  );
  return data.slots;
}

export async function confirmAppointment(clinicId: string, appointmentId: string) {
  return apiPatch<{ appointment: unknown }>(
    `/v1/clinics/${clinicId}/appointments/${appointmentId}/confirm`,
  );
}

export async function cancelAppointment(clinicId: string, appointmentId: string) {
  return apiPatch<{ appointment: unknown }>(
    `/v1/clinics/${clinicId}/appointments/${appointmentId}/cancel`,
  );
}

export async function updateAppointmentPatientName(
  clinicId: string,
  appointmentId: string,
  patientName: string,
) {
  return apiPatch<{ appointment: unknown; updated_appointment_count: number }>(
    `/v1/clinics/${clinicId}/appointments/${appointmentId}/patient-name`,
    { patient_name: patientName },
  );
}

export async function updateAppointmentStatus(
  clinicId: string,
  appointmentId: string,
  status: EditableAppointmentStatus,
) {
  return apiPatch<{ appointment: { id: string; status: EditableAppointmentStatus } }>(
    `/v1/clinics/${clinicId}/appointments/${appointmentId}/status`,
    { status },
  );
}

export async function rescheduleAppointment(
  clinicId: string,
  appointmentId: string,
  newSlotId: string,
) {
  return apiPatch<{ appointment: unknown }>(
    `/v1/clinics/${clinicId}/appointments/${appointmentId}/reschedule`,
    { new_slot_id: newSlotId },
  );
}

export type ManualAppointmentPayload = {
  patient_name: string;
  patient_phone?: string;
  patient_age: number;
  patient_date_of_birth?: string;
  slot_id?: string;
  doctor_id: string;
  clinic_service_id: string;
  reason_for_visit: string;
  appointment_start: string;
  appointment_end: string;
  is_followup?: boolean;
  override_reason?: string;
  status?: 'pending_confirmation' | 'confirmed';
};

export async function createManualAppointment(clinicId: string, payload: ManualAppointmentPayload) {
  const data = await apiPost<{ appointment: unknown }>(
    `/v1/clinics/${clinicId}/appointments`,
    payload,
  );
  return data.appointment;
}

export async function markAppointmentVisited(
  clinicId: string,
  appointmentId: string,
  payload: {
    visit_reason: string;
    examination_notes?: string;
    diagnosis?: string;
    advice?: string;
  },
) {
  return apiPatch<{ appointment: unknown; patient_visit: unknown }>(
    `/v1/clinics/${clinicId}/appointments/${appointmentId}/mark-visited`,
    payload,
  );
}

export async function resolveAppointmentActionRequest(
  clinicId: string,
  actionRequestId: string,
  payload: { status: 'approved' | 'rejected'; new_slot_id?: string },
) {
  return apiPatch<{ action_request: unknown; appointment?: unknown }>(
    `/v1/clinics/${clinicId}/appointments/action-requests/${actionRequestId}`,
    payload,
  );
}
