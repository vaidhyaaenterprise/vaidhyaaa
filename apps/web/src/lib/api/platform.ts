import type { AgentNumberStatus } from '@vaidya/shared';
import { apiGet, apiPatch, apiPost } from '@/lib/api/client';

export type PlatformClinicRow = {
  id: string;
  name: string;
  active: boolean;
  timezone?: string;
  onboarding_status: string;
  deleted_at?: string | null;
};

export type PlatformOnboardingResponse = {
  clinic: Record<string, unknown>;
  settings: (Partial<AgentNumberStatus> & {
    agent_enabled: boolean;
    answering_mode: string;
    booking_mode: string;
  }) | null;
  checklist: Record<string, boolean> | null;
  languages: unknown[];
  subscription: unknown;
};

export async function fetchPlatformClinics(signal?: AbortSignal) {
  const data = await apiGet<{ clinics: PlatformClinicRow[] }>(
    '/internal/platform/clinics',
    signal,
  );
  return data.clinics;
}

export async function fetchPlatformOnboarding(clinicId: string, signal?: AbortSignal) {
  return apiGet<PlatformOnboardingResponse>(
    `/internal/platform/clinics/${clinicId}/onboarding`,
    signal,
  );
}

export async function suspendPlatformClinic(clinicId: string) {
  return apiPost<{ clinic: PlatformClinicRow }>(`/internal/platform/clinics/${clinicId}/suspend`);
}

export async function activatePlatformClinic(clinicId: string) {
  return apiPost<{ clinic: PlatformClinicRow }>(`/internal/platform/clinics/${clinicId}/activate`);
}

export async function assignClinicAgentNumber(clinicId: string, phone: string) {
  const data = await apiPatch<{ agent_number: AgentNumberStatus }>(
    `/internal/platform/clinics/${clinicId}/agent-number`,
    { agent_phone_number: phone },
  );
  return data.agent_number;
}
