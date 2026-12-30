import type { CallInboxTranscriptResponse } from '@vaidya/shared';
import { apiGet, apiPatch, apiPost, apiPut, apiDelete } from '@/lib/api/client';

function clinicPath(clinicId: string, suffix: string) {
  return `/v1/clinics/${clinicId}${suffix}`;
}

export type DoctorApiRow = {
  id: string;
  name: string;
  qualification: string | null;
  user_id: string | null;
  active: boolean;
};

export type ServiceApiRow = {
  id: string;
  service_name: string;
  service_key: string;
  active: boolean;
};

export type DoctorServiceApiRow = {
  id: string;
  doctor_id: string;
  clinic_service_id: string;
  consultation_fee_amount: string | null;
  active: boolean;
};

export type BookingRuleApiRow = {
  id: string;
  doctor_id: string;
  clinic_service_id: string;
  slot_duration_minutes: number;
  capacity_per_slot: number;
  booking_horizon_days: number;
  effective_from?: string;
  version?: number;
  active: boolean;
};

export type BookingRulePatchPayload = Partial<{
  slot_duration_minutes: number;
  capacity_per_slot: number;
  implement_from: string;
}>;

export type ClinicHoursApiRow = {
  id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  active: boolean;
};

export type HolidayApiRow = {
  id: string;
  holiday_date: string;
  reason: string | null;
  is_full_day: boolean;
  active: boolean;
  applies_to_clinic: boolean;
  doctor_ids: string[];
  start_time?: string | null;
  end_time?: string | null;
};

export type DoctorScheduleApiRow = {
  id: string;
  doctor_id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  active: boolean;
  doctor_service_id?: string | null;
  effective_from?: string | null;
  effective_to?: string | null;
};

export type CallApiRow = {
  id: string;
  patient_phone: string | null;
  patient_name: string | null;
  started_at: string | null;
  duration_seconds: number | null;
  outcome: string | null;
  summary: string | null;
  recording_url: string | null;
};

export type CallInboxApiRow = {
  id: string;
  call_id: string | null;
  source_type:
    | 'appointment_request'
    | 'appointment_action_request'
    | 'callback_request'
    | 'emergency_incident'
    | 'conversation_message'
    | 'call';
  source_id: string;
  patient_phone: string | null;
  patient_name: string | null;
  patient_id: string | null;
  occurred_at: string;
  /** Clinic wall-clock value for display, without a timezone suffix. */
  occurred_at_local?: string;
  started_at: string | null;
  ended_at: string | null;
  duration_seconds: number | null;
  outcome:
    | 'appointment_booked'
    | 'appointment_cancelled'
    | 'appointment_rescheduled'
    | 'general_inquiry'
    | 'callback_requested'
    | 'emergency'
    | 'other';
  action_needed:
    | 'confirmation_needed'
    | 'appointment_action_needed'
    | 'callback_needed'
    | 'emergency_response'
    | 'none';
  summary: string | null;
  recording_url: string | null;
  recording_expires_at: string | null;
  transcript_expires_at: string | null;
  transcript_available?: boolean;
  created_appointment_request_id: string | null;
  created_callback_request_id: string | null;
  created_emergency_incident_id: string | null;
  appointment_action_request_id: string | null;
  appointment_start: string | null;
  source_status: string | null;
};

export type PatientHistoryItemApiRow = {
  kind: 'visit' | 'appointment';
  id: string;
  at: string;
  at_local?: string;
  doctor_id: string;
  doctor_name: string;
  clinic_service_id: string;
  clinic_service_name: string;
  reason_for_visit: string;
  examination_notes?: string;
  diagnosis?: string;
  advice?: string;
  status?: string;
  appointment_request_id?: string | null;
};

export type PatientHistoryApiRow = {
  id: string;
  name: string;
  phone: string | null;
  gender: string | null;
  age: number | null;
  date_of_birth: string | null;
  history: PatientHistoryItemApiRow[];
};

export async function fetchDoctors(
  clinicId: string,
  signal?: AbortSignal,
  purpose?: 'manual-booking',
) {
  const path = purpose === 'manual-booking' ? '/doctors?purpose=manual-booking' : '/doctors';
  const data = await apiGet<{ doctors: DoctorApiRow[] }>(clinicPath(clinicId, path), signal);
  return data.doctors;
}

export async function createDoctor(
  clinicId: string,
  payload: { name: string; qualification?: string; registration_number?: string },
) {
  const data = await apiPost<{ doctor: DoctorApiRow }>(clinicPath(clinicId, '/doctors'), payload);
  return data.doctor;
}

export async function patchDoctor(
  clinicId: string,
  doctorId: string,
  patch: Partial<{ name: string; qualification: string; active: boolean }>,
) {
  const data = await apiPatch<{ doctor: DoctorApiRow }>(
    clinicPath(clinicId, `/doctors/${doctorId}`),
    patch,
  );
  return data.doctor;
}

export async function fetchServices(clinicId: string, signal?: AbortSignal) {
  const data = await apiGet<{ services: ServiceApiRow[] }>(
    clinicPath(clinicId, '/services'),
    signal,
  );
  return data.services;
}

export async function createService(
  clinicId: string,
  payload: { service_name: string; service_key?: string; active?: boolean },
) {
  const data = await apiPost<{ service: ServiceApiRow }>(
    clinicPath(clinicId, '/services'),
    payload,
  );
  return data.service;
}

export async function fetchDoctorServices(clinicId: string, signal?: AbortSignal) {
  const data = await apiGet<{ doctor_services: DoctorServiceApiRow[] }>(
    clinicPath(clinicId, '/doctor-services'),
    signal,
  );
  return data.doctor_services;
}

export async function createDoctorService(
  clinicId: string,
  payload: {
    doctor_id: string;
    clinic_service_id: string;
    consultation_fee_amount?: number;
    followup_fee_amount?: number;
    followup_valid_days?: number;
    active?: boolean;
  },
) {
  const data = await apiPost<{ doctor_service: DoctorServiceApiRow }>(
    clinicPath(clinicId, '/doctor-services'),
    payload,
  );
  return data.doctor_service;
}

export async function patchDoctorService(
  clinicId: string,
  mappingId: string,
  patch: Partial<{ consultation_fee_amount: number; active: boolean }>,
) {
  const data = await apiPatch<{ doctor_service: DoctorServiceApiRow }>(
    clinicPath(clinicId, `/doctor-services/${mappingId}`),
    patch,
  );
  return data.doctor_service;
}

export async function patchService(
  clinicId: string,
  serviceId: string,
  patch: Partial<{ service_name: string; active: boolean }>,
) {
  const data = await apiPatch<{ service: ServiceApiRow }>(
    clinicPath(clinicId, `/services/${serviceId}`),
    patch,
  );
  return data.service;
}

export async function deleteDoctor(clinicId: string, doctorId: string) {
  await apiDelete(clinicPath(clinicId, `/doctors/${doctorId}`));
}

export async function deleteService(clinicId: string, serviceId: string) {
  await apiDelete(clinicPath(clinicId, `/services/${serviceId}`));
}

export async function deleteDoctorService(clinicId: string, mappingId: string) {
  await apiDelete(clinicPath(clinicId, `/doctor-services/${mappingId}`));
}

export async function fetchBookingRules(clinicId: string, signal?: AbortSignal) {
  const data = await apiGet<{ booking_rules: BookingRuleApiRow[] }>(
    clinicPath(clinicId, '/booking-rules'),
    signal,
  );
  return data.booking_rules;
}

export async function patchBookingRule(
  clinicId: string,
  ruleId: string,
  patch: BookingRulePatchPayload,
) {
  const data = await apiPatch<{ booking_rule: BookingRuleApiRow }>(
    clinicPath(clinicId, `/booking-rules/${ruleId}`),
    patch,
  );
  return data.booking_rule;
}

export function confirmBookingRule(
  clinicId: string,
  ruleId: string,
  values: { slot_duration_minutes: number; capacity_per_slot: number },
) {
  return apiPost<{ booking_rules_confirmed: boolean }>(
    clinicPath(clinicId, `/booking-rules/${ruleId}/confirm`),
    values,
  );
}

export async function fetchClinicHours(clinicId: string, signal?: AbortSignal) {
  const data = await apiGet<{ hours: ClinicHoursApiRow[] }>(clinicPath(clinicId, '/hours'), signal);
  return data.hours.filter((row) => row.active);
}

export async function replaceClinicHours(
  clinicId: string,
  windows: Array<{ day_of_week: number; start_time: string; end_time: string; active: boolean }>,
) {
  const data = await apiPut<{ hours: ClinicHoursApiRow[] }>(clinicPath(clinicId, '/hours'), {
    windows,
  });
  return data.hours;
}

export async function fetchHolidays(clinicId: string, signal?: AbortSignal) {
  const data = await apiGet<{ holidays: HolidayApiRow[] }>(
    clinicPath(clinicId, '/holidays'),
    signal,
  );
  return data.holidays;
}

export async function createHoliday(
  clinicId: string,
  payload: { holiday_date: string; reason?: string; active?: boolean; doctor_ids?: string[] },
) {
  const data = await apiPost<{ holiday: HolidayApiRow }>(
    clinicPath(clinicId, '/holidays'),
    payload,
  );
  return data.holiday;
}

export async function patchHoliday(
  clinicId: string,
  holidayId: string,
  payload: Partial<{ holiday_date: string; reason: string; active: boolean; doctor_ids: string[] }>,
) {
  const data = await apiPatch<{ holiday: HolidayApiRow }>(
    clinicPath(clinicId, `/holidays/${holidayId}`),
    payload,
  );
  return data.holiday;
}

export async function fetchDoctorSchedules(
  clinicId: string,
  doctorId: string,
  signal?: AbortSignal,
) {
  const data = await apiGet<{ schedules: DoctorScheduleApiRow[] }>(
    clinicPath(clinicId, `/doctors/${doctorId}/schedules`),
    signal,
  );
  return data.schedules.filter((row) => row.active);
}

export async function fetchAllDoctorSchedules(clinicId: string, signal?: AbortSignal) {
  const data = await apiGet<{ schedules: DoctorScheduleApiRow[] }>(
    clinicPath(clinicId, '/doctor-schedules'),
    signal,
  );
  return data.schedules.filter((row) => row.active);
}

export async function replaceDoctorSchedules(
  clinicId: string,
  doctorId: string,
  windows: Array<{ day_of_week: number; start_time: string; end_time: string; active: boolean }>,
) {
  const data = await apiPut<{ schedules: DoctorScheduleApiRow[] }>(
    clinicPath(clinicId, `/doctors/${doctorId}/schedules`),
    { windows },
  );
  return data.schedules;
}

export async function replaceAllDoctorSchedules(
  clinicId: string,
  windows: Array<{ day_of_week: number; start_time: string; end_time: string; active: boolean }>,
) {
  const data = await apiPut<{ schedules: DoctorScheduleApiRow[] }>(
    clinicPath(clinicId, '/doctor-schedules'),
    { windows },
  );
  return data.schedules;
}

export async function fetchCalls(clinicId: string) {
  const data = await apiGet<{ calls: CallApiRow[] }>(clinicPath(clinicId, '/calls'));
  return data.calls;
}

export async function fetchCallInbox(
  clinicId: string,
  outcomes: CallInboxApiRow['outcome'][] = [],
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ limit: '200' });
  if (outcomes.length > 0) {
    params.set('outcomes', outcomes.join(','));
  }
  const data = await apiGet<{ items: CallInboxApiRow[]; next_cursor: string | null }>(
    clinicPath(clinicId, `/call-inbox?${params.toString()}`),
    signal,
  );
  return data.items;
}

export async function fetchCallTranscript(clinicId: string, callId: string, signal?: AbortSignal) {
  const data = await apiGet<CallInboxTranscriptResponse>(
    clinicPath(clinicId, `/call-inbox/${encodeURIComponent(callId)}/transcript`),
    signal,
  );
  return data.turns;
}

export type CallbackRequestApiRow = {
  id: string;
  patient_name: string | null;
  patient_phone: string | null;
  reason: string | null;
  status: 'pending' | 'completed' | 'cancelled';
  source_session_id: string | null;
  source_call_id: string | null;
  created_at: string;
  updated_at: string;
};

export async function fetchCallbackRequests(
  clinicId: string,
  status?: CallbackRequestApiRow['status'],
  signal?: AbortSignal,
) {
  const params = new URLSearchParams();
  if (status) {
    params.set('status', status);
  }
  const query = params.size > 0 ? `?${params.toString()}` : '';
  const data = await apiGet<{ callback_requests: CallbackRequestApiRow[] }>(
    clinicPath(clinicId, `/callback-requests${query}`),
    signal,
  );
  return data.callback_requests;
}

export async function completeCallbackRequest(clinicId: string, callbackRequestId: string) {
  const data = await apiPatch<{ callback_request: CallbackRequestApiRow }>(
    clinicPath(clinicId, `/callback-requests/${callbackRequestId}/complete`),
  );
  return data.callback_request;
}

export async function searchPatientHistory(
  clinicId: string,
  query: {
    phone?: string;
    name?: string;
    age?: number;
    date?: string;
  },
  signal?: AbortSignal,
) {
  const params = new URLSearchParams();
  if (query.phone) {
    params.set('phone', query.phone);
  }
  if (query.name) {
    params.set('name', query.name);
  }
  if (query.age !== undefined) {
    params.set('age', String(query.age));
  }
  if (query.date) {
    params.set('date', query.date);
  }

  const suffix = params.toString();
  const path = suffix
    ? clinicPath(clinicId, `/patients/history?${suffix}`)
    : clinicPath(clinicId, '/patients/history');

  const data = await apiGet<{ patients: PatientHistoryApiRow[] }>(path, signal);
  return data.patients;
}

export async function fetchPlatformNotifications(signal?: AbortSignal) {
  const data = await apiGet<{ notifications: unknown[] }>(
    '/internal/platform/notifications',
    signal,
  );
  return data.notifications;
}

export async function fetchPlatformJobHealth(signal?: AbortSignal) {
  return apiGet<{
    health: Array<{ status: string; count: number }>;
    recent_runs: Array<Record<string, unknown>>;
  }>('/internal/platform/jobs/health', signal);
}
