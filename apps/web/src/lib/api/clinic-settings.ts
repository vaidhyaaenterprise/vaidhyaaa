import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/api/client';

import type {
  AgentNumberStatus,
  ClinicDailyVoiceUsageResponse,
  ClinicProfilePatchInput,
  ClinicProfileResponse,
} from '@vaidya/shared';

export type ClinicSettingsResponse = Partial<AgentNumberStatus> & {
  clinic_id: string;
  agent_enabled: boolean;
  agent_limit_reached?: boolean;
  agent_usage?: ClinicDailyVoiceUsageResponse | null;
  booking_rules_confirmed?: boolean;
  setup_completed_once?: boolean;
  answering_mode: string;
  fallback_phone: string | null;
  overflow_after_rings: number | null;
  booking_mode: string;
  max_concurrent_calls: number;
  recording_retention_days: number;
  transcript_retention_days: number;
  notify_staff_on_pending_appointment: boolean;
  pending_appointment_notification_channel: string | null;
  allow_doctor_service_edit: boolean;
  allow_patient_auto_cancel: boolean;
};

type SettingsListener = (clinicId: string, settings: ClinicSettingsResponse) => void;
const settingsListeners = new Set<SettingsListener>();

/** Share confirmed settings between controls in this tab without caching auth data. */
export function subscribeClinicSettings(listener: SettingsListener): () => void {
  settingsListeners.add(listener);
  return () => {
    settingsListeners.delete(listener);
  };
}

export async function fetchClinicSettings(
  clinicId: string,
  signal?: AbortSignal,
  includeAgentUsage = false,
) {
  const data = await apiGet<{ settings: ClinicSettingsResponse }>(
    `/v1/clinics/${clinicId}/settings${includeAgentUsage ? '?include_agent_usage=true' : ''}`,
    signal,
  );
  return data.settings;
}

export async function refreshClinicSettings(clinicId: string, signal: AbortSignal) {
  const settings = await fetchClinicSettings(clinicId, signal);
  if (!signal.aborted) {
    for (const listener of settingsListeners) listener(clinicId, settings);
  }
}

export type ClinicProfile = ClinicProfileResponse;
export type ClinicProfilePatch = ClinicProfilePatchInput;

export async function fetchClinicProfile(clinicId: string, signal?: AbortSignal) {
  const data = await apiGet<{ clinic: ClinicProfile }>(`/v1/clinics/${clinicId}/profile`, signal);
  return data.clinic;
}

export async function patchClinicProfile(clinicId: string, patch: ClinicProfilePatch) {
  const data = await apiPatch<{ clinic: ClinicProfile }>(`/v1/clinics/${clinicId}/profile`, patch);
  return data.clinic;
}

export async function patchClinicSettings(
  clinicId: string,
  patch: Partial<ClinicSettingsResponse>,
) {
  const data = await apiPatch<{ settings: ClinicSettingsResponse }>(
    `/v1/clinics/${clinicId}/settings`,
    patch,
  );
  for (const listener of settingsListeners) listener(clinicId, data.settings);
  return data.settings;
}

export async function requestClinicAgentNumber(clinicId: string) {
  const data = await apiPost<{ settings: ClinicSettingsResponse }>(
    `/v1/clinics/${clinicId}/settings/agent-number-request`,
  );
  for (const listener of settingsListeners) listener(clinicId, data.settings);
  return data.settings;
}

export type ClinicSetupGuideStatus = {
  completed_once: boolean;
  booking_rules_confirmed: boolean;
};

export async function fetchClinicSetupGuideStatus(clinicId: string, signal?: AbortSignal) {
  const data = await apiGet<{ setup_guide: ClinicSetupGuideStatus }>(
    `/v1/clinics/${clinicId}/setup-guide`,
    signal,
  );
  return data.setup_guide;
}

export async function completeClinicSetupGuide(clinicId: string) {
  const data = await apiPost<{ setup_guide: ClinicSetupGuideStatus }>(
    `/v1/clinics/${clinicId}/setup-guide`,
    undefined,
    { retryTransient: true },
  );
  return data.setup_guide;
}

export function deleteClinicAccount(clinicId: string) {
  return apiDelete<{ deleted: true }>(`/v1/clinics/${clinicId}/settings/account`);
}
