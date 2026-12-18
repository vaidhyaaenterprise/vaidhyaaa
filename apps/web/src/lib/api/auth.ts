import { apiPost, apiRequest } from '@/lib/api/client';
import type { MeResponse } from '@/lib/api/types';
import type { ClinicRole } from '@vaidya/shared';

export type UsernamePasswordLoginResult = MeResponse & { access_token: string };

export async function loginWithUsernamePassword(
  username: string,
  password: string,
  role: ClinicRole,
) {
  // Login retries reuse the request ID, which deduplicates sign-in activity
  // while credentials are checked and a new session is issued. A single
  // bounded retry prevents a transient serverless cold start or connection
  // pool hand-off from surfacing as a failed sign-in.
  return apiPost<UsernamePasswordLoginResult>(
    '/v1/auth/login',
    { username, password, role },
    { retryTransient: true },
  );
}

export function revokePortalSession(signal: AbortSignal) {
  return apiRequest<{ ok: true }>('/v1/auth/logout', { method: 'POST', signal });
}

export function recordPortalSessionActivity(token: string, idleForMs: number) {
  return apiRequest<{ session_expires_in_ms: number }>('/v1/auth/session/activity', {
    method: 'POST',
    // A queued interaction belongs to the session that received it.
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ idle_for_ms: idleForMs }),
    keepalive: true,
  });
}

export type RegisterClinicAdminPayload = {
  clinic_name: string;
  clinic_phone: string;
  address_line1: string;
  city: string;
  state: string;
  country: string;
  zip_code: string;
  admin_name: string;
  admin_email: string;
  admin_phone: string;
  password: string;
  confirm_password: string;
};

export type RegisterClinicAdminResult = {
  email: string;
  clinic_unique_number: number;
};

export async function registerClinicAdmin(payload: RegisterClinicAdminPayload) {
  return apiPost<RegisterClinicAdminResult>('/v1/auth/register', payload);
}

export async function sendVerificationCode(email: string) {
  return apiPost<{ ok: true }>('/v1/auth/send-verification-code', { email });
}

export async function resendVerificationCode(email: string) {
  return apiPost<{ ok: true }>('/v1/auth/resend-verification-code', { email });
}

export async function verifyEmail(email: string, otp: string) {
  return apiPost<{ ok: true }>('/v1/auth/verify-email', { email, otp });
}

export async function forgotPassword(email: string) {
  return apiPost<{ ok: true }>('/v1/auth/forgot-password', { email });
}

export async function resendPasswordResetCode(email: string) {
  return apiPost<{ ok: true }>('/v1/auth/resend-password-reset-code', { email });
}

export async function verifyPasswordResetCode(email: string, otp: string) {
  return apiPost<{ ok: true }>('/v1/auth/verify-password-reset-code', { email, otp });
}

export async function resetPassword(email: string, otp: string, newPassword: string) {
  return apiPost<{ ok: true }>('/v1/auth/reset-password', {
    email,
    otp,
    new_password: newPassword,
    confirm_password: newPassword,
  });
}
