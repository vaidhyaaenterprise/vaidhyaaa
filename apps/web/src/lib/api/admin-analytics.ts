import { apiGet } from '@/lib/api/client';
import type { DoctorAnalyticsData } from '@/lib/api/doctor-analytics';

export type AdminAnalyticsQuery = {
  doctor_id?: string;
  from?: string;
  to?: string;
};

export type AdminAnalyticsDoctor = {
  id: string;
  name: string;
  active: boolean;
};

export type AdminAnalyticsResponse = {
  analytics: DoctorAnalyticsData;
  doctors: AdminAnalyticsDoctor[];
  filters: {
    doctor_id: string | null;
    from: string | null;
    to: string | null;
    timezone: string;
    defaulted_to_current_month: boolean;
  };
};

export function fetchAdminAnalytics(
  clinicId: string,
  query: AdminAnalyticsQuery = {},
  signal?: AbortSignal,
) {
  const params = new URLSearchParams();
  for (const key of ['doctor_id', 'from', 'to'] as const) {
    if (query[key]) params.set(key, query[key]);
  }
  const search = params.toString();
  return apiGet<AdminAnalyticsResponse>(
    `/v1/clinics/${clinicId}/appointments/admin-analytics${search ? `?${search}` : ''}`,
    signal,
  );
}
